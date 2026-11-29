"""The bounded JSON protocol of the isolated trigger-input validator."""

import contextlib
import json
import sys
from typing import BinaryIO, Literal, TypedDict, cast

from pydantic import JsonValue

MAX_REQUEST_BYTES = 1_048_576
MAX_RESPONSE_BYTES = 262_144
# Written once the validator is imported, so the parent can start its deadline then.
READY = b"ready\n"

type Limit = Literal["request_size", "time", "memory", "response_size"]


class ValidationRequest(TypedDict):
    schema: dict[str, JsonValue]
    input: dict[str, JsonValue]


def validation_limit(limit: Limit, *, seconds: float = 0) -> list[dict[str, str]]:
    """A controlled refusal naming the allowance that evaluating the contract exceeded."""
    messages: dict[Limit, str] = {
        "request_size": (
            f"The contract and input together exceed the {MAX_REQUEST_BYTES // 1024 // 1024} MiB "
            "validation request limit; send less input"
        ),
        "time": (
            f"Checking the input against its contract took longer than {seconds:g} seconds; "
            "send less input or simplify the contract's patterns and references"
        ),
        "memory": (
            "Checking the input against its contract exceeded the validator's memory limit; "
            "send less input or simplify the contract"
        ),
        "response_size": (
            "Checking the input produced more diagnostics than fit in the validator's response; "
            "fix the input and try again"
        ),
    }
    return [{"field": "", "message": messages[limit], "type": "validation_limit"}]


_MEMORY_RESPONSE = json.dumps(validation_limit("memory")).encode()
_RESPONSE_SIZE_RESPONSE = json.dumps(validation_limit("response_size")).encode()


def main(stdin: BinaryIO, stdout: BinaryIO) -> None:
    """Validate the parent's JSON request without emitting submitted values."""
    try:
        from app.workflows.contracts.input_schema import check_input_schema, schema_input_problems

        request_bytes = stdin.read(MAX_REQUEST_BYTES + 1)
        if len(request_bytes) > MAX_REQUEST_BYTES:
            problems = validation_limit("request_size")
        else:
            # Only the trusted parent writes this protocol. JSON values remain JSON
            # values, including deep input the validator will refuse with a field error.
            request = cast(ValidationRequest, json.loads(request_bytes))
            check_input_schema(request["schema"])
            problems = schema_input_problems(request["schema"], request["input"])
        response = json.dumps(problems, ensure_ascii=False, separators=(",", ":")).encode()
        if len(response) > MAX_RESPONSE_BYTES:
            response = _RESPONSE_SIZE_RESPONSE
    except MemoryError:
        # Allocate the refusal before validation, when the child still has room.
        response = _MEMORY_RESPONSE
    stdout.write(response)


def serve(stdin: BinaryIO, stdout: BinaryIO) -> None:
    """Import the validator, announce readiness, then answer the parent's one request."""
    # On MemoryError `main` imports again and refuses with the memory limit, not a crash.
    with contextlib.suppress(MemoryError):
        from app.workflows.contracts import input_schema  # noqa: F401 - the slow part of startup
    stdout.write(READY)
    stdout.flush()
    main(stdin, stdout)


if __name__ == "__main__":  # pragma: no cover - exercised through the child-process adapter
    serve(sys.stdin.buffer, sys.stdout.buffer)
