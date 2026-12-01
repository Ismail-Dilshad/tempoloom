from tl_ai_worker.jobs import Job, MemoryQueue, Outcome, drain, run


def test_a_job_runs_the_same_method_as_the_local_helper():
    assert run(Job("j1", "ping")) == Outcome("j1", ok=True, result="pong")


def test_a_failed_job_is_reported_not_raised():
    outcome = run(Job("j2", "no-such-method"))
    assert not outcome.ok and "no-such-method" in (outcome.error or "")


def test_drain_runs_every_waiting_job_in_order():
    queue = MemoryQueue([Job("a", "ping"), Job("b", "capabilities")])
    assert drain(queue) == 2
    assert [o.job_id for o in queue.done] == ["a", "b"]
    assert queue.take() is None
