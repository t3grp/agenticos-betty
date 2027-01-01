"""The synthetic Betty rollout stays unavailable without an exact opt-in (#245)."""

import subprocess
import sys
from pathlib import Path
from textwrap import dedent

import pytest

BEE_NODES = {
    "bee.collect",
    "bee.collect_job_ads",
    "bee.intake",
    "bee.promote",
    "bee.read_pointer",
    "bee.write_pointer",
    "bee.write_table",
}
RESEARCH_NODES = {
    "research.analyse",
    "research.brief",
    "research.cross_check",
    "research.guard",
    "research.intake",
    "research.privacy_review",
}
BETTY_NODES = BEE_NODES | RESEARCH_NODES


def _in_fresh_process(flag: str | None, body: str, *, research_flag: str | None = None) -> None:
    """Use a real import cache without changing the parent suite's registry or flag."""
    setup = (
        "import os\n"
        f"value = {flag!r}\n"
        "if value is None:\n"
        "    os.environ.pop('BETTY_BEE_WORKFLOWS_ENABLED', None)\n"
        "else:\n"
        "    os.environ['BETTY_BEE_WORKFLOWS_ENABLED'] = value\n"
        f"research_value = {research_flag!r}\n"
        "if research_value is None:\n"
        "    os.environ.pop('BETTY_RESEARCH_WORKFLOWS_ENABLED', None)\n"
        "else:\n"
        "    os.environ['BETTY_RESEARCH_WORKFLOWS_ENABLED'] = research_value\n"
        f"bee_nodes = {BEE_NODES!r}\n"
        f"research_nodes = {RESEARCH_NODES!r}\n"
        f"betty_nodes = {BETTY_NODES!r}\n"
    )
    # Fixed argv: this interpreter and a code string built here, never input from outside.
    result = subprocess.run(
        [sys.executable, "-c", setup + dedent(body)],
        cwd=Path(__file__).parents[1],
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )
    assert result.returncode == 0, result.stdout + result.stderr


@pytest.mark.parametrize("flag", [None, "", "0", "true", "01", " 1", "1 "])
def test_missing_or_inexact_opt_in_exposes_no_betty_nodes(flag: str | None) -> None:
    _in_fresh_process(
        flag,
        """
        from app.core.exceptions import BadRequestError
        from app.workflows import _registry as registry

        catalog = {definition.id for definition in registry.all_node_definitions()}
        assert not catalog & betty_nodes
        assert not set(registry.REGISTRY) & betty_nodes
        assert {'debug.echo', 'core.input', 'core.output', 'table.record.upsert'} <= catalog
        for node_id in betty_nodes:
            try:
                registry.get(node_id, 1)
            except BadRequestError:
                pass
            else:
                raise AssertionError(f'Disabled node remained reachable: {node_id}')
        """,
        research_flag=flag,
    )


def test_exact_opt_in_registers_all_thirteen_nodes_and_preserves_normal_builtins() -> None:
    _in_fresh_process(
        "1",
        """
        from app.workflows import _registry as registry

        catalog = {definition.id for definition in registry.all_node_definitions()}
        assert len(betty_nodes) == 13
        assert betty_nodes <= catalog
        assert {'debug.echo', 'core.input', 'core.output', 'table.record.upsert'} <= catalog
        definitions = {node_id: registry.get(node_id, 1) for node_id in catalog}
        registry.load_builtins()
        assert all(
            registry.get(node_id, 1) is definition
            for node_id, definition in definitions.items()
        )
        """,
        research_flag="1",
    )


@pytest.mark.parametrize(
    ("bee_flag", "research_flag", "expected"),
    [
        (None, None, set()),
        ("1", None, BEE_NODES),
        (None, "1", RESEARCH_NODES),
        ("1", "1", BETTY_NODES),
        ("1", "true", BEE_NODES),
        ("01", "1", RESEARCH_NODES),
    ],
)
def test_bee_and_research_opt_ins_are_independent(
    bee_flag: str | None, research_flag: str | None, expected: set[str]
) -> None:
    _in_fresh_process(
        bee_flag,
        f"expected = {expected!r}\n"
        + dedent(
            """
            from app.workflows import _registry as registry

            catalog = {definition.id for definition in registry.all_node_definitions()}
            assert catalog & betty_nodes == expected
            assert set(registry.REGISTRY) & betty_nodes == expected
            assert {'debug.echo', 'core.input', 'core.output', 'table.record.upsert'} <= catalog
            """
        ),
        research_flag=research_flag,
    )


def test_cached_imports_obey_the_gate_without_mutating_unrelated_registrations() -> None:
    _in_fresh_process(
        None,
        """
        import importlib
        import sys
        from dataclasses import replace

        from app.core.exceptions import BadRequestError
        from app.workflows import _registry as registry

        modules = {
            node_id: importlib.import_module('app.workflows.nodes.' + node_id.replace('.', '_'))
            for node_id in betty_nodes
        }
        assert not set(registry.REGISTRY) & betty_nodes
        registry.load_builtins()
        echo = registry.get('debug.echo', 1)
        for node_id in ('bee.custom', 'research.custom'):
            registry.register(replace(echo, id=node_id))
        unrelated = {
            node_id: dict(versions) for node_id, versions in registry.REGISTRY.items()
        }

        seen = {}
        for bee_flag, research_flag, expected in (
            ('1', '0', bee_nodes),
            ('1', '1', betty_nodes),
            ('0', '1', research_nodes),
            ('true', '01', set()),
            ('1', '0', bee_nodes),
        ):
            os.environ['BETTY_BEE_WORKFLOWS_ENABLED'] = bee_flag
            os.environ['BETTY_RESEARCH_WORKFLOWS_ENABLED'] = research_flag
            enabled = {d.id: d for d in registry.all_node_definitions() if d.id in betty_nodes}
            assert set(enabled) == expected
            assert set(registry.REGISTRY) == set(unrelated) | expected
            for node_id, definition in enabled.items():
                assert seen.setdefault(node_id, definition) is definition
            for node_id, module in modules.items():
                assert sys.modules['app.workflows.nodes.' + node_id.replace('.', '_')] is module
            for node_id, versions in unrelated.items():
                for version, definition in versions.items():
                    assert registry.get(node_id, version) is definition
            for node_id in betty_nodes - expected:
                try:
                    registry.get(node_id, 1)
                except BadRequestError:
                    pass
                else:
                    raise AssertionError(f'Warm registry exposed disabled node: {node_id}')
        """,
    )
