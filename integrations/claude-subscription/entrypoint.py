"""Apply the native users' network boundary before starting the private RPC server."""

import os

from network_guard import install_network_guard

install_network_guard()
# Stdlib asyncio, not uvloop: uvloop's debug mode can segfault when an async-generator
# finalizer runs during frame teardown. Remove this when a fixed uvloop release is available:
# https://github.com/MagicStack/uvloop/pull/756
os.execvp(
    "python",
    [
        "python",
        "-m",
        "uvicorn",
        "server:from_environment",
        "--factory",
        "--host",
        "0.0.0.0",
        "--port",
        "8080",
        "--no-access-log",
        "--loop",
        "asyncio",
    ],
)
