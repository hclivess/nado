"""A block from a peer is rebuilt from OUR parent (loops/block_pipeline.rebuild_block): what the peer may not decide is
derived again, so a lie changes the hash and produce_block refuses it; what is the producer's to say comes through
unchanged, so an honest block keeps its hash however late it is rebuilt. And the author must be the slot's winner."""
import _harness
HOME = _harness.isolate("nado-test-rebuild-")
from types import SimpleNamespace

import ops.block_ops as B
from loops.block_pipeline import BlockPipeline

t = _harness.Report()
WINNER, OTHER = "ndo" + "a" * 46, "ndo" + "b" * 46
PARENT = {"block_number": 41, "block_hash": "11" * 32, "cumulative_fees": 700, "cumulative_weight": 9000}
winner = [WINNER]
asked = []


def derive(parent, number):
    asked.append((parent["block_number"], number))
    return {"creator": winner[0], "reward": 500, "block_weight": 33}


B.derive_header = derive
node = BlockPipeline.__new__(BlockPipeline)
node.memserver = SimpleNamespace(latest_block=PARENT)

honest = B.construct_block(block_timestamp=1_700_000_000, block_number=42, parent_hash=PARENT["block_hash"], creator=WINNER,
                           transaction_pool=[], block_reward=500, parent_cumulative_fees=700, parent_cumulative_weight=9000,
                           block_weight=33, chain_id="as-the-peer-labelled-it", state_root="22" * 32, exec_root="33" * 32,
                           exec_cursor=7)
t.check("an honest block comes back byte for byte, its old timestamp and its roots included", node.rebuild_block(honest) == honest)
t.check("the header is derived from our parent, for the next height", asked == [(41, 42)], asked)
for field, lie in (("block_creator", OTHER), ("block_reward", 5_000_000), ("cumulative_fees", 1), ("cumulative_weight", 10 ** 9),
                   ("block_number", 43), ("parent_hash", "44" * 32)):
    t.check(f"has the field {field}", field in honest)
    rebuilt = node.rebuild_block({**honest, field: lie})
    t.check(f"a peer's own {field} is not taken over", rebuilt == honest, rebuilt.get(field))
for field in ("state_root", "exec_root"):
    rebuilt = node.rebuild_block({**honest, field: "55" * 32})
    t.check(f"the producer's {field} comes through for verify_block to judge, and changes the hash",
            rebuilt[field] == "55" * 32 and rebuilt["block_hash"] != honest["block_hash"])


def refused(block):
    try:
        node.validate_block_producer(block)
    except ValueError as e:
        return str(e)
    return None


t.check("the slot's winner may author the block", refused(honest) is None)
t.check("anybody else may not", "not the selected winner" in (refused({**honest, "block_creator": OTHER}) or ""))
t.check("a block without an author is refused", refused({k: v for k, v in honest.items() if k != "block_creator"}) is not None)
winner[0] = None
t.check("no eligible producer means no valid block, a block that names nobody included",
        "fail-closed" in (refused(honest) or "") and "fail-closed" in (refused({**honest, "block_creator": None}) or ""))
t.done("ALL PASS — a received block is judged by our own parent")
