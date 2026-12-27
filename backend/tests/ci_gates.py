"""Reads the `if:` gates of `.github/workflows/ci.yml` as structure, not as text.

Shared by `test_ci_workflow.py` and `test_ci_changed_scope.py`. A gate is
`inputs.only_job == '<option>' || ((inputs.only_job || 'all') == 'all' && (<original>))`,
or `(inputs.only_job || 'all') == 'all' && (<original>)` for a job with no option. These
helpers split that shape apart so a test can compare the original on its own.
"""

# No option: these run only with `all`, so a partial run skips them rather than reporting them.
ALL_ONLY_JOBS = [
    "e2e",
    "checked-source",
    "frontend-shards",
    "parsing-eval",
    "quick-check",
    "smb-broker",
    "smb-broker-samba",
]
ALL_CHECK = "(inputs.only_job || 'all') == 'all'"
ONLY_JOB_OPTIONS = [
    "all",
    "test",
    "lint",
    "lint-frontend",
    "build-frontend",
    "test-frontend",
    "e2e-shards",
    "security",
    "docs",
]
OPTION_FOR_JOB = {
    "lint": "lint",
    "test": "test",
    "test-shard": "test",
    "lint-frontend": "lint-frontend",
    "build-frontend": "build-frontend",
    "test-frontend": "test-frontend",
    "e2e-shards": "e2e-shards",
    "security": "security",
    "docs": "docs",
}


def _body(expression: str) -> str:
    """The text inside `${{ ... }}`, stripped."""
    return expression.strip().removeprefix("${{").removesuffix("}}").strip()


def _split(expression: str, operator: str) -> list[str]:
    """Split on `operator` where it sits outside every parenthesis, so structure is compared."""
    parts: list[str] = []
    depth = 0
    start = 0
    i = 0
    while i < len(expression):
        ch = expression[i]
        if ch == "(":
            depth += 1
        elif ch == ")":
            depth -= 1
        elif depth == 0 and expression.startswith(operator, i):
            parts.append(expression[start:i].strip())
            i += len(operator)
            start = i
            continue
        i += 1
    parts.append(expression[start:].strip())
    return parts


def _unwrap(text: str) -> str:
    """Remove one pair of parentheses only when they enclose the whole text."""
    text = text.strip()
    if not text.startswith("("):
        return text
    depth = 0
    for i, ch in enumerate(text):
        if ch == "(":
            depth += 1
        elif ch == ")":
            depth -= 1
            if depth == 0 and i != len(text) - 1:
                return text
    return text[1:-1].strip()
