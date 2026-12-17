"""Betty Phase 3 standalone modules (synthetic only).

Each ``phase3_<slug>`` module in this package landed as its own draft PR
(#388-#411, master issue #387) with no ``__init__.py`` of its own. This
package marker is added by the integration PR so the API adapter in
``app.services.betty_phase3`` has a stable import root.

Deliberately no eager imports here: a module whose PR has not merged yet
must not stop the application booting. The adapter imports each module
lazily, per endpoint, and answers 503 naming the missing module.
"""
