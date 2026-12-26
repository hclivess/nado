#!/usr/bin/env bash
# Run EVERY tests/test_*.py the way it must be run — isolated HOME (never the live node's data dir), testnet
# mode, Python STARK kernels allowed except for the two tests that certify the shipped native path — and fail
# on any non-zero exit or FAIL line. Runs the .mjs/.js wallet tests with node too, and SKIPS the LIVE tests. The suite is print-PASS/FAIL scripts, not pytest: `pytest tests/` collects
# three functions and goes green (2026-09-02 audit).
#
# Usage: scripts/run_tests.sh [--fast | --slow] [pattern]          (default: every test, both tiers)
#   --fast   only the tests whose last measured time is under 60 s (the ~440 that take ~30 CPU-min together)
#   --slow   only the rest (the ~60 proving tests that took 6.9 CPU-hours of the 7.4 on 2026-10-10)
#
# TIERS AND SCHEDULING (2026-10-10). The whole suite took 1 h 56 min wall: 444 tests under 60 s used 1,776 CPU-s and
# 62 tests used 24,699, and they started in alphabetical order, so the longest ones began whenever their letter came
# up and the run ended on a lone hour-long test. Now:
#   - every test's wall time is RECORDED after it runs, in $NADO_TEST_TIMES (default ~/.cache/nado-tests/times.tsv —
#     outside the checkout on purpose: a file the runner rewrites at a tracked path is a dirty tree the fleet's
#     fast-forward has to fight; a tracked build product at its generated path once stalled every node's update);
#   - a test never measured on this machine falls back to the hand-kept SLOW list below (measured seconds), and
#     a test on neither is assumed fast;
#   - tests start LONGEST FIRST, so the long ones overlap each other and the short ones fill the gaps;
#   - each test's timeout is 3x its last measured time, never under NADO_TEST_TIMEOUT. A test that TIMES OUT is
#     recorded at the timeout it hit, so the next run gives it 3x that instead of failing the same way again.
#
#   NADO_TEST_TIMEOUT   the per-test timeout FLOOR in seconds (default 900)
#   NADO_TEST_SLOW_TIMEOUT  optional: a floor for the slow tier only (CI's native job sets it)
#   NADO_TEST_TIMES     the measured-times file (see above)
#   PY_ORACLE           interpreter for tests that use `cryptography` as a TEST ORACLE (default python3). The node's
#                       venv deliberately has no such dependency (ops/tpm_aik.py), so those tests run where it exists.
#   NADO_TEST_JOBS      parallel jobs (default: half the CPUs; every job gets its own HOME)
#   NADO_TEST_EXCLUDE   a file of "<test name>  <reason>" lines (e.g. tests/ci_exclude.txt): each is listed as
#                       EXCLUDED with its reason — never silently dropped — and not run. CI uses it for the tests
#                       that need the Rust kernels or hours of proving; everything else runs on every push.
#
# SKIPS ARE REPORTED, NOT HIDDEN: a test that prints SKIP lines still counts as OK (a declared skip is not a failure),
# but the summary lists every such test with its SKIP lines, and every LIVE / EXCLUDED / other-tier test with why.
set -u
cd "$(dirname "$0")/.."
TIER=all
while [ $# -gt 0 ]; do
  case "$1" in
    --fast) TIER=fast; shift;;
    --slow) TIER=slow; shift;;
    --all) TIER=all; shift;;
    --) shift; break;;
    -h|--help) sed -n '2,36p' "$0"; exit 0;;
    # An empty pattern is a caller's file list that came out empty, never a wish for the whole suite: it started all of
    # it, the hour-long proof tests included, on the machine that runs the live node (2026-12-26). No argument = all.
    "") echo "run_tests.sh: the pattern is empty: give a test's path, or no pattern at all for the whole suite" >&2; exit 2;;
    -*) echo "run_tests.sh: unknown option $1 (--fast, --slow, or a pattern)" >&2; exit 2;;
    *) break;;
  esac
done
PY=${PY:-nado_venv/bin/python}
PY_ORACLE=${PY_ORACLE:-python3}
# .mjs/.js: the wallet/JS tests, run with node (the .js ones — CommonJS — matched no glob until 2026-10-10). The two
# named files are tests kept under their names because CI, the pre-push hook and CLAUDE.md call them by it
# (tests/test_every_file_in_tests_is_run_or_declared.py declares every non-test_* file in tests/ and why).
PAT=${1:-'tests/test_*.py tests/test_*.mjs tests/test_*.js tests/i18n_coverage.mjs tests/selftest_vectors_crosscheck.mjs'}
TMO=${NADO_TEST_TIMEOUT:-900}
STMO=${NADO_TEST_SLOW_TIMEOUT:-0}
NCPU=$(nproc 2>/dev/null || getconf _NPROCESSORS_ONLN 2>/dev/null || echo 2)
JOBS=${NADO_TEST_JOBS:-$(( NCPU / 2 > 0 ? NCPU / 2 : 1 ))}
FAST_MAX=60
TIMES=${NADO_TEST_TIMES:-${XDG_CACHE_HOME:-${HOME:-/tmp}/.cache}/nado-tests/times.tsv}
OUT=$(mktemp -d /tmp/nado-tests.XXXXXX)
NATIVE_ONLY=""      # tests FATAL under NADO_ALLOW_PYTHON_KERNELS (certify the shipped native path); the last, test_fold_cache_persist, retired in G9
# THE SLOW LIST — the fallback when this machine has no measurement of a test (a fresh clone, CI, a new host): every
# test measured at 60 s or more, with its seconds. Measured 2026-10-10 (/tmp/nado-tests.Y1P3TF, 12 cores, 2 jobs)
# unless noted. Keep a test here when it is slow anywhere; a measurement on this machine always wins.
#   The two Land page tests render the page in a software-rendered browser (SwiftShader): the far trees arrive in
#   ~2 min, a sky map finishes in 2–7 min — measured 2026-11-11 on this host under load, not slow anywhere else.
#   test_wide_pool_depth 748 s ran within a minute or three of the old 900 s cap. (The Goldilocks settle-proof tests that
#   once topped this list, up to 2 h 28 min each, were retired with that prover in G9, and the pool tests — wide, field,
#   join-split, shielded-contract — with their pools in G9 slice 5; the Goldilocks STARK's own tests, test_recursive_row
#   605 s down to test_proof_query_full 63 s, with execnode/stark in G9 slice 4, which also took the proving out of
#   test_zk_review_2026_09_24 and test_review_round2.)
SLOW="
test_the_clouds_stand_in_the_pages_sky_where_the_reference_puts_them 420
test_far_buildings_stand_on_the_page_beyond_the_view_distance_as_boxes_in_one_draw 200
test_people_on_the_page_are_makehuman_bodies_drawn_in_one_instanced_pass 240
test_a_part_is_chosen_in_the_bag_placed_into_its_neighbours_and_flown_as_a_craft_in_the_page 300
test_far_trees_stand_on_the_page_beyond_the_view_distance 116
test_hexholm_engine_conserves_resources 137
test_msg_ratchet 122
test_fork_resolution_pruned 105
test_hexholm_contract_lifecycle 75
test_stormhold_engine_referee 73
test_zkvm_runtime 65
"
# LIVE tests talk to the node this checkout runs (tests/test_tests_are_isolated.py keeps this list and the tree in
# step): test_otc_swap_e2e POSTS real transactions with the operator's keys. Never batched — run one by hand, knowingly.
LIVE="test_otc_swap_e2e test_nft_market_live_e2e test_otc_market_maker_live_e2e"
# A test cut off by its timeout never reaches its cleanup, and the browser it started in a group of its own ran on: one such
# drew a Land page at 100 % CPU for 84 minutes (2026-12-23). Whatever still carries the test's home is ended with it.
# $1 is a test's home: matched as the WHOLE of HOME, or as a path below it, never as a prefix (home-test_a is also the start
# of home-test_a_b, which may still be running). An interrupted run passes each of its homes in turn.
end_left() {
  local p; for p in $({ grep -lszxF -- "HOME=$1" /proc/[0-9]*/environ; grep -lsaF -- "$1/" /proc/[0-9]*/cmdline; } | cut -d/ -f3 | sort -u); do
    kill -9 "$p" 2>/dev/null; done; return 0
}
export -f end_left
# A browser installed as a snap sees a /tmp of its own: the profile it is told to keep in the test's home lands in
# $SNAP_TMP/snap.<name>/tmp/…, which removing the home never touched. 247 profiles and 21 run directories, about 10 GB,
# had gathered there (2026-12-23). $1 is a home or a whole run's directory, and goes from both places.
SNAP_TMP=${NADO_SNAP_TMP:-/tmp/snap-private-tmp}
drop() { local d; rm -rf "${1:?}"; for d in "$SNAP_TMP"/snap.*/"${1#/}"; do [ -d "$d" ] && rm -rf "$d"; done; return 0; }
export SNAP_TMP; export -f drop
run_one() {
  t=$1; tmo=$2; n=$(basename "$t"); n=${n%.py}; n=${n%.mjs}; n=${n%.js}; h="$OUT/home-$n"
  case " $LIVE " in *" $n "*) printf "%-8s rc=%-3s fails=%-2s skips=%-2s %s\n" "LIVE" "-" "-" "-" "$n (skipped: talks to the live node)"; return;; esac
  if [ -n "${NADO_TEST_EXCLUDE:-}" ]; then
    why=$(awk -v n="$n" '$1 == n { $1 = ""; sub(/^ +/, ""); print; exit }' "$NADO_TEST_EXCLUDE")
    if [ -n "$why" ]; then printf "%-8s rc=%-3s fails=%-2s skips=%-2s %s\n" "EXCLUDED" "-" "-" "-" "$n ($why)"; return; fi
  fi
  run=("$PY" "$t"); case "$t" in *.mjs|*.js) run=(node "$t");; esac
  case "$t" in *.py)
    if grep -qE "^[[:space:]]*(from|import) cryptography" "$t" && ! "$PY" -c "import cryptography" 2>/dev/null \
       && "$PY_ORACLE" -c "import cryptography" 2>/dev/null; then run=("$PY_ORACLE" "$t"); fi;;
  esac
  flags="NADO_ALLOW_PYTHON_KERNELS=1"; case " $NATIVE_ONLY " in *" $n "*) flags="";; esac
  # TMPDIR=$h: every tempfile.mkdtemp() a test makes (105 sites beyond the HOME line, 2026-09-22) lands
  # under its own home instead of /tmp, and that home goes the moment the test ends. 8,000 unprefixed
  # tmpXXXXXXXX directories were found in /tmp that day, almost all from these tests.
  mkdir -p "$h"; s0=$(date +%s)
  # The Rust toolchain lives in the REAL home, which a test no longer sees: name it, or cargo looks for it in the
  # throwaway HOME (or in /root, which a CI runner may not read) and eight crate tests fail for that alone (2026-12-22).
  rust=""; [ -d "${RUSTUP_HOME:-$HOME/.rustup}" ] && rust="RUSTUP_HOME=${RUSTUP_HOME:-$HOME/.rustup} CARGO_HOME=${CARGO_HOME:-$HOME/.cargo}"
  # INVARIANT: git may read THIS tree inside a test. A worktree of a checkout owned by another account is "dubious
  # ownership" to git, and env -i drops the caller's own exception, so two tests failed there for that alone (2026-12-24).
  env -i PATH="$PATH" HOME="$h" TMPDIR="$h" NADO_TESTNET=1 \
    GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=safe.directory GIT_CONFIG_VALUE_0="$PWD" $rust $flags timeout "$tmo" "${run[@]}" > "$OUT/$n.log" 2>&1
  rc=$?; secs=$(( $(date +%s) - s0 ))
  # HERE, not at the end of a green run: one failing test used to keep all ~950 homes, up to 6.3 GB a run (2026-12-23)
  end_left "$h"
  drop "$h"
  fails=$(grep -c '^FAIL' "$OUT/$n.log"); skips=$(grep -c '^SKIP' "$OUT/$n.log")
  st=OK; [ "$rc" = 124 ] && st=TIMEOUT; { [ "$rc" != 0 ] || [ "$fails" != 0 ]; } && [ "$st" = OK ] && st=FAIL
  # a TIMEOUT is recorded at the timeout it hit (a lower bound), so the next run's 3x gives it room
  printf "%s\t%s\t%s\t%s\n" "$n" "$secs" "$st" "$s0" >> "$OUT/times.new"
  printf "%-8s rc=%-3s fails=%-2s skips=%-2s %s %ss\n" "$st" "$rc" "$fails" "$skips" "$n" "$secs"
}
export -f run_one; export OUT PY PY_ORACLE NATIVE_ONLY LIVE NADO_TEST_EXCLUDE

# fold this run's measurements into the times file (the latest per test wins) — on ANY exit, so an interrupted run
# still teaches the next one
save_times() {
  [ -s "$OUT/times.new" ] || return 0
  mkdir -p "$(dirname "$TIMES")" 2>/dev/null || return 0
  { [ -f "$TIMES" ] && cat "$TIMES"; cat "$OUT/times.new"; } \
    | awk -F'\t' 'NF >= 2 { last[$1] = $0 } END { for (k in last) print last[k] }' | sort > "$TIMES.tmp.$$" \
    && mv "$TIMES.tmp.$$" "$TIMES"
}
# the homes of tests an interrupt cut short go too; the logs stay
trap 'save_times; for h in "$OUT"/home-*; do end_left "$h"; done; rm -rf "${OUT:?}"/home-*; for d in "$SNAP_TMP"/snap.*/"${OUT#/}"; do [ -d "$d" ] && rm -rf "$d"; done; rmdir "$OUT" 2>/dev/null' EXIT   # (rmdir: a run that logged nothing keeps no directory; one with logs keeps them)
trap 'exit 130' INT TERM

# THE PLAN: "<estimate> <timeout> <tier> <source> <path>" per test, longest first
plan=$(
  { [ -f "$TIMES" ] && awk -F'\t' '{ print "M", $1, $2 }' "$TIMES"
    echo "$SLOW" | awk 'NF == 2 { print "S", $1, $2 }'
    ls $PAT 2>/dev/null | awk '{ print "T", $0 }'; } |
  awk -v tmo="$TMO" -v stmo="$STMO" -v fast="$FAST_MAX" '
    $1 == "M" { m[$2] = $3; next }
    $1 == "S" { s[$2] = $3; next }
    $1 == "T" { p = $2; n = p; sub(/.*\//, "", n); sub(/\.(py|mjs|js)$/, "", n)
                if (n in m) { e = m[n]; src = "measured" } else if (n in s) { e = s[n]; src = "slow-list" } else { e = 0; src = "unmeasured" }
                tier = (e >= fast) ? "slow" : "fast"
                t = 3 * e; if (t < tmo) t = tmo; if (tier == "slow" && t < stmo) t = stmo
                printf "%d %d %s %s %s\n", e, t, tier, src, p }' |
  sort -k1,1nr -k5,5)
[ -n "$plan" ] || { echo "run_tests.sh: no test matches: $PAT" >&2; exit 2; }
deferred=$(echo "$plan" | awk -v tier="$TIER" 'tier != "all" && $3 != tier')
torun=$(echo "$plan" | awk -v tier="$TIER" 'tier == "all" || $3 == tier')
echo "---- $(echo "$torun" | grep -c .) test(s), tier $TIER, $JOBS jobs, longest first; times: $TIMES"
[ -n "$torun" ] && echo "$torun" | awk '{ print $5, $2 }' | xargs -P "$JOBS" -n 2 bash -c 'run_one "$0" "$1"' | tee "$OUT/summary.txt"
touch "$OUT/summary.txt"

# ---- the report: skips with their reasons, then the verdict
if [ -n "$deferred" ]; then
  other=$([ "$TIER" = fast ] && echo slow || echo fast)
  echo "---- $(echo "$deferred" | grep -c .) test(s) in the $other tier not run (scripts/run_tests.sh --$other):"
  echo "$deferred" | awk '{ printf "  %-8s ~%ss (%s) %s\n", "DEFERRED", $1, $4, $5 }' | head -${NADO_TEST_LIST_MAX:-200}
fi
nskip=$(awk '$4 ~ /^skips=[1-9]/ || $1 == "LIVE" || $1 == "EXCLUDED"' "$OUT/summary.txt" | grep -c .)
if [ "$nskip" != 0 ]; then
  echo "---- $nskip test(s) skipped something (a declared skip is not a failure; each says why):"
  awk '$1 == "LIVE" || $1 == "EXCLUDED" { $2 = $3 = $4 = ""; print "  " $0 }' "$OUT/summary.txt" | tr -s ' '
  for n in $(awk '$4 ~ /^skips=[1-9]/ { print $5 ":" $1 }' "$OUT/summary.txt" | sort); do
    st=${n#*:}; n=${n%%:*}; echo "  $n ($st):"; grep '^SKIP' "$OUT/$n.log" | sort | uniq -c | sort -rn | head -10 | sed 's/^ */      /'
  done
fi
bad=$(grep -c -E '^(FAIL|TIMEOUT)' "$OUT/summary.txt")
# A GREEN RUN LEAVES NOTHING BEHIND. A run with a failure keeps the LOGS in $OUT, never a home; logs older than three days go.
find /tmp -maxdepth 1 -name 'nado-tests.*' -user "$(id -un)" -mtime +3 -exec rm -rf {} + 2>/dev/null
if [ "$bad" = 0 ]; then
  save_times; trap - EXIT
  echo "---- $(grep -c '^OK' "$OUT/summary.txt") ok, 0 failed; all green, $OUT removed"
  drop "$OUT"
  exit 0
fi
echo "---- failed or timed out:"; grep -E '^(FAIL|TIMEOUT)' "$OUT/summary.txt" | sed 's/^/  /'
echo "---- $(grep -c '^OK' "$OUT/summary.txt") ok, $bad failed/timed out; logs in $OUT"
exit 1
