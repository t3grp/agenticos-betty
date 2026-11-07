"""Cloudflare Email Sending provider: one JSON POST to the account's REST API.

Cloudflare Email Sending has no SMTP endpoint, so `EMAIL_PROVIDER=cloudflare` is
the way to send from a domain whose mail Cloudflare runs.
"""

import logging

import httpx

from app.services.email.providers.base import EmailMessage, SendResult

logger = logging.getLogger(__name__)

_API = "https://api.cloudflare.com/client/v4/accounts/{account_id}/email/sending/send"

# Set by Cloudflare itself; naming one in `headers` fails the whole request with
# E_HEADER_NOT_ALLOWED, so a caller's value is dropped rather than the mail.
_PLATFORM_HEADERS = frozenset({"message-id", "date", "mime-version", "return-path"})


class CloudflareProvider:
    delivers = True
    """It hands the message to Cloudflare, which sends it. As with SMTP, `accepted`
    is as far as this process can see."""

    def __init__(self, api_token: str, account_id: str, timeout: float = 30.0) -> None:
        self.api_token = api_token
        self.account_id = account_id
        self.timeout = timeout

    def _payload(self, message: EmailMessage) -> dict:
        sender = (
            f"{message.from_name} <{message.from_email}>"
            if message.from_name
            else message.from_email
        )
        payload: dict = {
            "from": sender,
            "to": message.to,
            "subject": message.subject,
            "text": message.text,
            "html": message.html,
        }
        if message.cc:
            payload["cc"] = message.cc
        if message.bcc:
            payload["bcc"] = message.bcc
        if message.reply_to:
            payload["reply_to"] = message.reply_to
        headers = {
            name: value
            for name, value in message.headers.items()
            if name.lower() not in _PLATFORM_HEADERS
        }
        if len(headers) != len(message.headers):
            logger.warning("cloudflare_email_headers_dropped", extra={"to": message.to})
        if headers:
            payload["headers"] = headers
        return payload

    async def send(self, message: EmailMessage) -> SendResult:
        if message.attachments:
            # Cloudflare takes attachments, but this provider does not map them yet:
            # refusing beats sending the mail without them.
            return SendResult(
                provider_message_id="",
                accepted=False,
                error="The cloudflare email provider does not support attachments",
            )
        url = _API.format(account_id=self.account_id)
        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                response = await client.post(
                    url,
                    json=self._payload(message),
                    headers={"Authorization": f"Bearer {self.api_token}"},
                )
        except (httpx.HTTPError, httpx.InvalidURL) as exc:
            # The exception text can carry the request, so only its type is kept.
            logger.error(
                "cloudflare_email_failed",
                extra={"error_kind": type(exc).__name__, "to": message.to},
            )
            return SendResult(
                provider_message_id="", accepted=False, error="Cloudflare request failed"
            )

        try:
            body = response.json()
        except ValueError:
            body = {}
        if not isinstance(body, dict):
            body = {}

        if response.is_success and body.get("success") is True:
            result = body.get("result") or {}
            message_id = str(result.get("message_id") or result.get("id") or "")
            logger.info(
                "cloudflare_email_sent",
                extra={"message_id": message_id, "to": message.to, "subject": message.subject},
            )
            return SendResult(provider_message_id=message_id, accepted=True)

        errors = body.get("errors") or []
        first = errors[0] if errors and isinstance(errors[0], dict) else {}
        error = str(first.get("message") or f"Cloudflare returned HTTP {response.status_code}")
        logger.error(
            "cloudflare_email_rejected",
            extra={"status": response.status_code, "error": error, "to": message.to},
        )
        return SendResult(provider_message_id="", accepted=False, error=error)
