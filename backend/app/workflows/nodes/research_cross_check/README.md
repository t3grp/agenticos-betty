# research_cross_check

Recomputes each cited figure from its observation. Writes nothing itself.

A model step on its own agent profile (`spends_budget`, `resource_check`). The child agent's
prompt and answer are stored in its run transcript (`AgentRunnerService.execute` defaults
`said` to the prompt, and the transcript records both), so released observation figures can
outlive the staged batch's TTL. Until a retention policy for those transcripts is decided,
the research chain runs on synthetic observations only, not on real rows. See
`app/services/betty_research.py` for the pure rules it applies to the answer.
