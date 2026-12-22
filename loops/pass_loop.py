"""The one shape every node thread has: do a pass, record that it finished, sleep, repeat until terminate.

A pass that raises is logged and the loop goes on. Only a pass that RETURNS counts as finished: `/status` `jobs` names a
loop that has not finished one for `stale_s` seconds, whether its pass hangs, its thread died, or every pass raises (#98).
Without that, such a loop looks healthy until what it produces goes stale."""
import threading
import time
import traceback

from config import get_timestamp_seconds
from ops import jobs


class PassLoop(threading.Thread):
    loop_name = None                # as /status `jobs` and the error log name it
    run_interval = 1                # seconds between passes
    stale_s = jobs.STALE_S          # longest honest wait for a finished pass

    def __init__(self):
        super().__init__()
        self.duration = 0           # seconds the last finished pass took

    def prepare(self) -> None:
        """Once, on the thread, before the first pass. The loop is already watched, so a start that hangs or dies is named."""

    def one_pass(self) -> None:
        raise NotImplementedError

    def progress(self) -> None:
        """This loop is alive. Called after every finished pass; a pass that rightly runs long calls it per step."""
        jobs.succeeded(self.loop_name)

    def run(self) -> None:
        jobs.watch(self.loop_name, stale_s=self.stale_s)
        self.prepare()
        while not self.memserver.terminate:
            pause = self.run_interval
            try:
                start = get_timestamp_seconds()
                self.one_pass()
                self.duration = get_timestamp_seconds() - start
                self.progress()
            except Exception as e:
                self.logger.error(f"Error in {self.loop_name}: {e} {traceback.format_exc()}")
                pause = 1
            time.sleep(pause)
        self.logger.info(f"{self.loop_name}: termination code reached, bye")
