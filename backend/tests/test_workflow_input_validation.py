"""Schema admission has a real deadline, bounded concurrency and reaped children."""

import asyncio
import io
import json
import os
import resource
import sys
import weakref
from unittest.mock import AsyncMock

import anyio
import pytest

from app.core.exceptions import RateLimitError
from app.services.workflow_execution import input_validation
from app.services.workflow_execution.exceptions import WorkflowInputValidationUnavailableError
from app.workflows.contracts import input_schema, input_schema_worker
from app.workflows.contracts.input_schema import MAX_SCHEMA_BYTES, check_input_schema

pytestmark = pytest.mark.anyio


@pytest.mark.parametrize("platform", ["linux", "darwin"])
def test_launcher_preserves_supported_resource_limits(
    monkeypatch: pytest.MonkeyPatch, platform: str
) -> None:
    limits: list[tuple[int, tuple[int, int]]] = []
    launched: list[tuple[str, list[str]]] = []

    def set_limit(kind: int, value: tuple[int, int]) -> None:
        limits.append((kind, value))

    def launch(executable: str, arguments: list[str]) -> None:
        launched.append((executable, arguments))

    monkeypatch.setattr(sys, "platform", platform)
    monkeypatch.setattr(sys, "argv", ["launcher", "3", "268435456", "python", "-I"])
    monkeypatch.setattr(resource, "getrlimit", lambda kind: (resource.RLIM_INFINITY,) * 2)
    monkeypatch.setattr(resource, "setrlimit", set_limit)
    monkeypatch.setattr(os, "execv", launch)
    exec(input_validation._LAUNCHER, {})  # noqa: S102 - exercise the repository-owned launcher
    expected = [(resource.RLIMIT_CPU, (3, 3))]
    if platform == "linux":
        expected.append((resource.RLIMIT_AS, (268435456, 268435456)))
    assert limits == expected
    assert launched == [("python", ["python", "-I"])]


def test_linux_memory_limit_failure_does_not_start_an_unbounded_validator(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def set_limit(kind: int, value: tuple[int, int]) -> None:
        if kind == resource.RLIMIT_AS:
            raise ValueError("Memory limit refused")

    def launch(executable: str, arguments: list[str]) -> None:
        pytest.fail("A validator without its required limits must not start")

    monkeypatch.setattr(sys, "platform", "linux")
    monkeypatch.setattr(sys, "argv", ["launcher", "3", "268435456", "python", "-I"])
    monkeypatch.setattr(resource, "getrlimit", lambda kind: (resource.RLIM_INFINITY,) * 2)
    monkeypatch.setattr(resource, "setrlimit", set_limit)
    monkeypatch.setattr(os, "execv", launch)
    with pytest.raises(ValueError, match="Memory limit refused"):
        exec(input_validation._LAUNCHER, {})  # noqa: S102 - exercise the repository-owned launcher


@pytest.mark.parametrize("character", ["x", "界"])
def test_oversized_schema_is_refused_before_publication(character: str) -> None:
    with pytest.raises(ValueError, match=f"at most {MAX_SCHEMA_BYTES} bytes"):
        check_input_schema({"description": character * MAX_SCHEMA_BYTES})


class Stdout:
    """The child's stdout: its READY line, then the answer read in chunks."""

    def __init__(self, child: Child, line: bytes) -> None:
        self.child = child
        self.line = line
        self.pos = 0
        self.reads = 0

    async def readline(self) -> bytes:
        return self.line

    async def read(self, size: int) -> bytes:
        await self.child.release.wait()
        self.reads += 1
        chunk = self.child.output[self.pos : self.pos + size]
        self.pos += len(chunk)
        if not chunk:
            self.child.returncode = self.child.exit_code
            self.child.done.set()
        return chunk


class Stdin:
    def __init__(self, child: Child) -> None:
        self.child = child

    def write(self, data: bytes) -> None:
        assert json.loads(data).keys() == {"schema", "input"}
        self.child.started.set()

    async def drain(self) -> None:
        return None

    def close(self) -> None:
        return None


class Child:
    def __init__(
        self,
        output: bytes = b"[]",
        *,
        returncode: int = 0,
        blocked: bool = False,
        ready: bytes = input_schema_worker.READY,
    ) -> None:
        self.output = output
        self.stdout = Stdout(self, ready)
        self.stdin = Stdin(self)
        self.exit_code = returncode
        self.returncode: int | None = None
        self.killed = False
        self.started = asyncio.Event()
        self.release = asyncio.Event()
        self.done = asyncio.Event()
        if not blocked:
            self.release.set()

    def kill(self) -> None:
        self.killed = True
        self.returncode = -9
        self.done.set()

    async def wait(self) -> int:
        await self.done.wait()
        assert self.returncode is not None
        return self.returncode


def test_worker_returns_only_safe_constraint_errors() -> None:
    request = {
        "schema": {"properties": {"name": {"type": "integer"}}},
        "input": {"name": "private-input"},
    }
    output = io.BytesIO()
    input_schema_worker.main(io.BytesIO(json.dumps(request).encode()), output)
    assert json.loads(output.getvalue()) == [
        {"field": "name", "message": "Must be of type integer", "type": "type"}
    ]
    assert b"private-input" not in output.getvalue()


def test_worker_refuses_oversized_protocol_input(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(input_schema_worker, "MAX_REQUEST_BYTES", 4)
    output = io.BytesIO()
    input_schema_worker.main(io.BytesIO(b"too large"), output)
    assert json.loads(output.getvalue()) == input_schema_worker.validation_limit("request_size")


def test_worker_bounds_the_encoded_error_response(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(input_schema_worker, "MAX_RESPONSE_BYTES", 4)
    request = {"schema": {"required": ["missing"]}, "input": {}}
    output = io.BytesIO()
    input_schema_worker.main(io.BytesIO(json.dumps(request).encode()), output)
    assert json.loads(output.getvalue()) == input_schema_worker.validation_limit("response_size")


async def test_valid_and_invalid_nested_inputs_use_the_same_contract() -> None:
    schema = {
        "$defs": {"name": {"type": "string", "minLength": 2}},
        "properties": {"names": {"type": "array", "items": {"$ref": "#/$defs/name"}}},
    }
    assert await input_validation.schema_problems(schema, {"names": ["Ada"]}) == []
    assert await input_validation.schema_problems(schema, {"names": ["x"]}) == [
        {
            "field": "names.0",
            "message": "Must contain at least 2 characters",
            "type": "minLength",
        }
    ]


async def test_oversized_request_starts_no_child(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(input_validation, "MAX_REQUEST_BYTES", 1)
    spawn = AsyncMock()
    monkeypatch.setattr(asyncio, "create_subprocess_exec", spawn)
    assert await input_validation.schema_problems({}, {}) == (
        input_schema_worker.validation_limit("request_size")
    )
    spawn.assert_not_awaited()


def test_evaluation_deadline_is_two_seconds() -> None:
    # The contract: a 3600-second evaluation would pass every other test in this file.
    assert input_validation.VALIDATION_SECONDS == 2
    assert input_validation.STARTUP_SECONDS == 10


async def test_deadline_kills_and_reaps_the_child(monkeypatch: pytest.MonkeyPatch) -> None:
    child = Child(blocked=True)
    monkeypatch.setattr(asyncio, "create_subprocess_exec", AsyncMock(return_value=child))
    monkeypatch.setattr(input_validation, "VALIDATION_SECONDS", 0.01)
    # Outer bound: without the evaluation deadline this fails with TimeoutError, not a hang.
    assert await asyncio.wait_for(input_validation.schema_problems({}, {}), 5) == (
        input_schema_worker.validation_limit("time", seconds=0.01)
    )
    assert child.killed and child.done.is_set()


async def test_disconnect_during_reap_keeps_the_slot_until_the_child_stops(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # A second cancellation while the child is being reaped must not release the slot early.
    class Slow(Child):
        def __init__(self) -> None:
            super().__init__(blocked=True)
            self.reaped = False

        async def wait(self) -> int:
            await self.done.wait()
            await anyio.sleep(0.05)
            self.reaped = True
            assert self.returncode is not None
            return self.returncode

    child = Slow()
    monkeypatch.setattr(asyncio, "create_subprocess_exec", AsyncMock(return_value=child))
    task = asyncio.create_task(input_validation.schema_problems({}, {}))
    await child.started.wait()
    task.cancel()
    await asyncio.sleep(0.01)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert child.killed and child.reaped


async def test_slow_startup_does_not_spend_the_validation_deadline(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # A cold interpreter plus imports on a loaded host used to refuse every contract.
    async def slow_start(*args: object, **kwargs: object) -> Child:
        await anyio.sleep(0.2)
        return Child()

    monkeypatch.setattr(asyncio, "create_subprocess_exec", slow_start)
    monkeypatch.setattr(input_validation, "VALIDATION_SECONDS", 0.05)
    assert await input_validation.schema_problems({}, {}) == []


async def test_startup_has_its_own_hard_deadline(monkeypatch: pytest.MonkeyPatch) -> None:
    cancelled = asyncio.Event()

    async def hung_start(*args: object, **kwargs: object) -> Child:
        try:
            await anyio.sleep(10)
        finally:
            cancelled.set()
        raise AssertionError("The startup deadline must cancel this wait")

    monkeypatch.setattr(asyncio, "create_subprocess_exec", hung_start)
    monkeypatch.setattr(input_validation, "STARTUP_SECONDS", 0.01)
    with pytest.raises(WorkflowInputValidationUnavailableError) as refused:
        await input_validation.schema_problems({}, {})
    assert refused.value.status_code == 503
    assert refused.value.details == {"reason": "start_timeout"}
    assert cancelled.is_set()


async def test_child_that_never_becomes_ready_is_killed_after_the_startup_deadline(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class Refuse:
        def write(self, data: bytes) -> None:
            raise AssertionError("A child that is not ready must not be sent the request")

        async def drain(self) -> None:
            return None

        def close(self) -> None:
            return None

    child = Child(blocked=True)
    child.stdin = Refuse()  # type: ignore[assignment]

    async def never_ready() -> bytes:
        await anyio.sleep(10)
        return b""

    child.stdout.readline = never_ready  # type: ignore[method-assign]
    monkeypatch.setattr(asyncio, "create_subprocess_exec", AsyncMock(return_value=child))
    monkeypatch.setattr(input_validation, "STARTUP_SECONDS", 0.01)
    with pytest.raises(WorkflowInputValidationUnavailableError) as refused:
        await input_validation.schema_problems({}, {})
    assert refused.value.details == {"reason": "start_timeout"}
    assert child.killed and child.done.is_set()


@pytest.mark.parametrize("line", [b"", b"[]"])
async def test_child_that_exits_or_misspeaks_before_ready_is_reaped(
    monkeypatch: pytest.MonkeyPatch, line: bytes
) -> None:
    child = Child(ready=line, returncode=1)
    monkeypatch.setattr(asyncio, "create_subprocess_exec", AsyncMock(return_value=child))
    with pytest.raises(WorkflowInputValidationUnavailableError) as refused:
        await input_validation.schema_problems({}, {})
    assert refused.value.details == {"reason": "failed"}
    assert child.killed and child.done.is_set()


def test_worker_announces_readiness_before_it_answers() -> None:
    output = io.BytesIO()
    request = {"schema": {"type": "object"}, "input": {}}
    input_schema_worker.serve(io.BytesIO(json.dumps(request).encode()), output)
    assert output.getvalue() == input_schema_worker.READY + b"[]"


def test_each_resource_refusal_names_the_limit_that_fired() -> None:
    limits: tuple[input_schema_worker.Limit, ...] = (
        "request_size",
        "time",
        "memory",
        "response_size",
    )
    messages = {
        limit: input_schema_worker.validation_limit(limit, seconds=2)[0]["message"]
        for limit in limits
    }
    assert len(set(messages.values())) == 4
    assert "1 MiB" in messages["request_size"]
    assert "2 seconds" in messages["time"]
    assert "memory" in messages["memory"]
    assert all(
        input_schema_worker.validation_limit(limit)[0]["type"] == "validation_limit"
        for limit in messages
    )


async def test_cleanup_reaps_a_child_that_already_exited() -> None:
    child = await asyncio.create_subprocess_exec(input_validation.sys.executable, "-c", "pass")
    await child.wait()
    await input_validation._kill_and_reap(child)
    assert child.returncode == 0


async def test_saturation_refuses_without_starting_another_child(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    child = Child(blocked=True)
    spawn = AsyncMock(return_value=child)
    monkeypatch.setattr(asyncio, "create_subprocess_exec", spawn)
    monkeypatch.setattr(input_validation, "MAX_VALIDATIONS", 1)
    monkeypatch.setattr(input_validation, "_gates", weakref.WeakKeyDictionary())

    async def validate() -> None:
        assert await input_validation.schema_problems({}, {}) == []

    async with anyio.create_task_group() as group:
        group.start_soon(validate)
        await child.started.wait()
        with pytest.raises(RateLimitError) as refused:
            await input_validation.schema_problems({}, {})
        assert refused.value.status_code == 429
        assert refused.value.details["stage"] == "workflow_input_validation"
        assert spawn.await_count == 1
        child.release.set()
    spawn.return_value = Child()  # a fresh child: the first one's answer has been read
    assert await input_validation.schema_problems({}, {}) == []


async def test_cancellation_stops_child_before_releasing_capacity(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    child = Child(blocked=True)
    monkeypatch.setattr(asyncio, "create_subprocess_exec", AsyncMock(return_value=child))
    async with anyio.create_task_group() as group:
        group.start_soon(input_validation.schema_problems, {}, {})
        await child.started.wait()
        group.cancel_scope.cancel()
    assert child.killed and child.done.is_set()
    assert not input_validation._gate().locked()


async def test_launch_failure_has_no_submitted_data_in_the_refusal(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        asyncio, "create_subprocess_exec", AsyncMock(side_effect=OSError("private-error"))
    )
    with pytest.raises(WorkflowInputValidationUnavailableError) as refused:
        await input_validation.schema_problems({}, {"value": "private-input"})
    assert refused.value.status_code == 503
    assert refused.value.details == {"reason": "not_started"}
    assert "private" not in str(refused.value.details)


@pytest.mark.parametrize(
    ("output", "returncode", "reason"),
    [
        (b"[]", 1, "failed"),
        (b"private-invalid-output", 0, "invalid_output"),
        (b"[{}]", 0, "invalid_output"),
        (b"x" * (input_validation.MAX_RESPONSE_BYTES + 1), 0, "invalid_output"),
    ],
)
async def test_failed_or_malformed_child_answers_do_not_admit_input(
    monkeypatch: pytest.MonkeyPatch, output: bytes, returncode: int, reason: str
) -> None:
    monkeypatch.setattr(
        asyncio,
        "create_subprocess_exec",
        AsyncMock(return_value=Child(output, returncode=returncode)),
    )
    with pytest.raises(WorkflowInputValidationUnavailableError) as refused:
        await input_validation.schema_problems({}, {})
    assert refused.value.details == {"reason": reason}
    assert "private" not in str(refused.value)


async def test_exponential_reference_work_does_not_block_the_event_loop(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    definitions = {"d30": {"type": "object"}}
    for index in range(29, -1, -1):
        definitions[f"d{index}"] = {
            "allOf": [{"$ref": f"#/$defs/d{index + 1}"}, {"$ref": f"#/$defs/d{index + 1}"}]
        }
    schema = {"$defs": definitions, "$ref": "#/$defs/d0"}
    monkeypatch.setattr(input_validation, "VALIDATION_SECONDS", 1)
    alive = 0
    finished = asyncio.Event()

    async def heartbeat() -> None:
        nonlocal alive
        while not finished.is_set():
            alive += 1
            await anyio.sleep(0.01)

    async with anyio.create_task_group() as group:
        group.start_soon(heartbeat)
        problems = await input_validation.schema_problems(schema, {})
        finished.set()
    assert problems == input_schema_worker.validation_limit("time", seconds=1)
    assert alive > 1


@pytest.mark.parametrize("stage", ["check_input_schema", "schema_input_problems", "encode"])
def test_worker_memory_exhaustion_returns_a_preallocated_resource_refusal(
    monkeypatch: pytest.MonkeyPatch, stage: str
) -> None:
    request = json.dumps(
        {"schema": {"type": "object"}, "input": {"secret": "private-input"}}
    ).encode()

    def exhaust(*args: object, **kwargs: object) -> None:
        raise MemoryError("private allocator detail")

    if stage == "encode":
        monkeypatch.setattr(json, "dumps", exhaust)
    else:
        monkeypatch.setattr(input_schema, stage, exhaust)
    output = io.BytesIO()
    input_schema_worker.main(io.BytesIO(request), output)
    assert json.loads(output.getvalue()) == input_schema_worker.validation_limit("memory")
    assert b"private" not in output.getvalue()


async def test_over_long_line_before_ready_is_refused_not_raised(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    child = Child(blocked=True)

    async def overrun() -> bytes:
        raise ValueError("Separator is not found, and chunk exceed the limit")

    child.stdout.readline = overrun  # type: ignore[method-assign]
    monkeypatch.setattr(asyncio, "create_subprocess_exec", AsyncMock(return_value=child))
    with pytest.raises(WorkflowInputValidationUnavailableError) as refused:
        await input_validation.schema_problems({}, {})
    assert refused.value.details == {"reason": "failed"}
    assert child.killed and child.done.is_set()


async def test_oversized_answer_is_refused_after_one_capped_read(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # The parent must stop at the first chunk over the cap, not buffer the whole answer.
    child = Child(output=b"x" * 1_000_000)
    monkeypatch.setattr(asyncio, "create_subprocess_exec", AsyncMock(return_value=child))
    monkeypatch.setattr(input_validation, "MAX_RESPONSE_BYTES", 4)
    with pytest.raises(WorkflowInputValidationUnavailableError) as refused:
        await input_validation.schema_problems({}, {})
    assert refused.value.details == {"reason": "invalid_output"}
    assert child.stdout.reads == 1
    assert child.killed and child.done.is_set()


async def test_a_child_that_never_stops_releases_the_slot_after_the_reap_bound(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class Stuck(Child):
        async def wait(self) -> int:
            await anyio.sleep(10)
            return -9

    child = Stuck(blocked=True)
    monkeypatch.setattr(asyncio, "create_subprocess_exec", AsyncMock(return_value=child))
    monkeypatch.setattr(input_validation, "VALIDATION_SECONDS", 0.01)
    monkeypatch.setattr(input_validation, "REAP_SECONDS", 0.05)
    assert await asyncio.wait_for(input_validation.schema_problems({}, {}), 3) == (
        input_schema_worker.validation_limit("time", seconds=0.01)
    )
    assert child.killed
    assert input_validation._gate().locked() is False


async def test_answer_over_the_cap_is_refused_even_if_the_reader_returns_it(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # The capped reader refuses first; this pins the second guard for any future reader.
    child = Child(blocked=True)
    monkeypatch.setattr(asyncio, "create_subprocess_exec", AsyncMock(return_value=child))
    monkeypatch.setattr(input_validation, "MAX_RESPONSE_BYTES", 4)

    async def unbounded(process: object, encoded: bytes) -> bytes:
        child.started.set()
        child.returncode = 0  # a clean exit, so the size guard is the check that refuses
        return (
            b"[" + b" " * 8 + b"]"
        )  # valid JSON, only over the cap: the size guard must refuse it

    monkeypatch.setattr(input_validation, "_exchange", unbounded)
    child.release.set()
    with pytest.raises(WorkflowInputValidationUnavailableError) as refused:
        await input_validation.schema_problems({}, {})
    assert refused.value.details == {"reason": "invalid_output"}
