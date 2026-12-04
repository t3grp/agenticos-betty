"""The synthetic Betty rollout stays unavailable without an exact opt-in (#245)."""

import subprocess
import sys
from pathlib import Path
from textwrap import dedent

import pytest

BETTY_NODES = {
    "bee.intake",
    "bee.promote",
    "bee.read_pointer",
    "bee.write_pointer",
    "bee.write_table",
    "research.analyse",
    "research.brief",
    "research.cross_check",
    "research.guard",
    "research.intake",
    "research.privacy_review",
}


def _in_fresh_process(flag: str | None, body: str) -> None:
    """Use a real import cache without changing the parent suite's registry or flag."""
    setup = (
        "import os\n"
        f"value = {flag!r}\n"
        "if value is None:\n"
        "    os.environ.pop('BETTY_BEE_WORKFLOWS_ENABLED', None)\n"
        "else:\n"
        "    os.environ['BETTY_BEE_WORKFLOWS_ENABLED'] = value\n"
        f"betty_nodes = {BETTY_NODES!r}\n"
    )
    # Fixed argv: this interpreter and a code string built here, never input from outside.
    result = subprocess.run(  # noqa: S603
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
    )


def test_exact_opt_in_registers_all_eleven_nodes_and_preserves_normal_builtins() -> None:
    _in_fresh_process(
        "1",
        """
        from app.workflows import _registry as registry

        catalog = {definition.id for definition in registry.all_node_definitions()}
        assert len(betty_nodes) == 11
        assert betty_nodes <= catalog
        assert {'debug.echo', 'core.input', 'core.output', 'table.record.upsert'} <= catalog
        definitions = {node_id: registry.get(node_id, 1) for node_id in catalog}
        registry.load_builtins()
        assert all(registry.get(node_id, 1) is definition for node_id, definition in definitions.items())
        """,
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

        os.environ['BETTY_BEE_WORKFLOWS_ENABLED'] = '1'
        enabled = {d.id: d for d in registry.all_node_definitions() if d.id in betty_nodes}
        assert set(enabled) == betty_nodes
        for node_id, module in modules.items():
            assert sys.modules['app.workflows.nodes.' + node_id.replace('.', '_')] is module

        os.environ.pop('BETTY_BEE_WORKFLOWS_ENABLED')
        assert not {d.id for d in registry.all_node_definitions()} & betty_nodes
        assert set(registry.REGISTRY) == set(unrelated)
        for node_id, versions in unrelated.items():
            for version, definition in versions.items():
                assert registry.get(node_id, version) is definition
        for node_id in betty_nodes:
            try:
                registry.get(node_id, 1)
            except BadRequestError:
                pass
            else:
                raise AssertionError(f'Warm registry exposed disabled node: {node_id}')

        os.environ['BETTY_BEE_WORKFLOWS_ENABLED'] = '1'
        assert all(registry.get(node_id, 1) is definition for node_id, definition in enabled.items())
        assert all(
            registry.get(node_id, version) is definition
            for node_id, versions in unrelated.items()
            for version, definition in versions.items()
        )
        """,
    )
