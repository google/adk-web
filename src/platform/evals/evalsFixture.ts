// Copyright 2026 Google LLC
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     https://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

// Fixture data for route 11 (`platform/evals/evalsSource.ts`): Harbor eval runs for the
// harness agents, generated from a fixed seed so every load and every test
// sees the same trials. Case names follow Terminal-Bench.
import {
  groupTrialsByCase,
  type AgentEvals,
  type CandidateConfig,
  type EvalRun,
  type TrialCandidate,
  type TrialRecord,
  type TrialStep,
} from './evalRunModel.ts';
import { INTERNAL_SAMPLE_EVAL_AGENTS } from '../../hub/internalSamplesLoader.ts';

/** mulberry32: a small seeded generator, so the fixture never changes between loads. */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hash = (text: string) => [...text].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0, 7);

interface CaseSeed {
  name: string;
  difficulty: number;
  input: string;
  command: string;
}

const TB_CASES: CaseSeed[] = [
  { name: 'fix-git-merge', difficulty: 0.25, input: 'A merge left conflict markers in src/. Resolve them so the test suite passes.', command: 'git status && git diff --name-only --diff-filter=U' },
  { name: 'build-cython-ext', difficulty: 0.55, input: 'Build the Cython extension in ./fastmath and make `pytest tests/` pass.', command: 'pip install -e . && python setup.py build_ext --inplace' },
  { name: 'sqlite-with-gcov', difficulty: 0.7, input: 'Compile SQLite with gcov instrumentation and report line coverage for the shell.', command: './configure CFLAGS="--coverage" && make sqlite3' },
  { name: 'regex-log', difficulty: 0.35, input: 'Write a regex that matches the dates in access.log whose line also has an IPv4 address.', command: "grep -nE '[0-9]{4}-[0-9]{2}-[0-9]{2}' access.log | head" },
  { name: 'pytorch-model-cli', difficulty: 0.6, input: 'Wrap model.pt in a CLI that reads an image path and prints the predicted digit.', command: 'python -c "import torch; print(torch.load(\'model.pt\').keys())"' },
  { name: 'crack-7z-hash', difficulty: 0.8, input: 'Recover the password of secret.7z and write it to /app/solution.txt.', command: '7z2john secret.7z > hash.txt && john hash.txt' },
  { name: 'polyglot-c-py', difficulty: 0.75, input: 'Write main.c.py that runs as Python and compiles as C, printing the n-th Fibonacci number.', command: 'gcc -x c main.c.py -o fib && ./fib 10 && python3 main.c.py 10' },
  { name: 'openssl-selfsigned-cert', difficulty: 0.3, input: 'Create a self-signed certificate for localhost valid for 365 days in /app/ssl.', command: 'openssl req -x509 -newkey rsa:2048 -nodes -days 365 -subj /CN=localhost' },
  { name: 'chess-best-move', difficulty: 0.65, input: 'Read the board in chess_board.png and write the best move for white in UCI notation.', command: 'python -c "import chess; print(chess.__version__)"' },
  { name: 'log-summary-date-ranges', difficulty: 0.45, input: 'Summarize ERROR counts per day in logs/ for the last 7, 30 and all days into summary.csv.', command: "awk '/ERROR/ {print $1}' logs/*.log | sort | uniq -c" },
  { name: 'qemu-startup', difficulty: 0.85, input: 'Boot the Alpine image under QEMU and leave a serial console listening on port 6665.', command: 'qemu-system-x86_64 -nographic -serial telnet:127.0.0.1:6665,server,nowait' },
  { name: 'nginx-request-logging', difficulty: 0.4, input: 'Configure nginx on port 8080 to log method, path and latency to /var/log/nginx/bench.log.', command: 'nginx -t && nginx -s reload' },
];

const SWE_CASES: CaseSeed[] = [
  { name: 'astropy-12907', difficulty: 0.45, input: 'separability_matrix gives the wrong answer for nested CompoundModels. Fix it.', command: 'pytest astropy/modeling/tests/test_separable.py -q' },
  { name: 'django-11099', difficulty: 0.2, input: 'UsernameValidator accepts a trailing newline. Make it reject one.', command: 'python -m pytest tests/auth_tests/test_validators.py -q' },
  { name: 'requests-2317', difficulty: 0.4, input: 'method = builtin_str(method) turns b"GET" into "b\'GET\'". Fix the conversion.', command: 'pytest test_requests.py -k method -q' },
  { name: 'sympy-20590', difficulty: 0.6, input: 'Symbol instances gained a __dict__ in 1.7. Restore __slots__ behaviour.', command: 'pytest sympy/core/tests/test_basic.py -q' },
  { name: 'flask-4045', difficulty: 0.3, input: 'Raise an error when a blueprint name contains a dot.', command: 'pytest tests/test_blueprints.py -q' },
  { name: 'pylint-7080', difficulty: 0.7, input: '--recursive=y ignores ignore-paths. Make the two options work together.', command: 'pytest tests/test_self.py -k recursive -q' },
  { name: 'xarray-4094', difficulty: 0.65, input: 'to_unstacked_dataset breaks for single-dimension variables. Fix the round trip.', command: 'pytest xarray/tests/test_dataset.py -k unstacked -q' },
  { name: 'seaborn-3190', difficulty: 0.5, input: 'Color mapping fails with boolean data. Make bool hue values map like categories.', command: 'pytest tests/_core/test_scales.py -q' },
];

interface ExperimentSeed {
  job: string;
  startedAt: string;
  finished?: boolean;
  candidate: TrialCandidate;
  config: CandidateConfig;
  skill: number;
  /** Chance a trial hits an infrastructure error. */
  infra?: number;
  costPerTrial: number;
}

const CLAUDE: CandidateConfig = { name: 'claude-code', model_name: 'anthropic/claude-opus-4-5', kwargs: { reasoning_effort: 'high' }, skills: [], env: ['ANTHROPIC_API_KEY'] };
const REFERENCE_HARNESS_140: CandidateConfig = { name: 'reference_harness', model_name: 'google/gemini-3-pro', kwargs: { agents_cli_wheel: 'dist/v0.14.0/reference_harness.whl', compaction: 'off' }, skills: ['bash', 'edit'], env: ['GOOGLE_CLOUD_PROJECT'] };
const REFERENCE_HARNESS_142: CandidateConfig = { name: 'reference_harness', model_name: 'google/gemini-3-pro', kwargs: { agents_cli_wheel: 'dist/v0.14.2/reference_harness.whl', compaction: '167k' }, skills: ['bash', 'edit', 'subagents'], env: ['GOOGLE_CLOUD_PROJECT'] };
const AGY: CandidateConfig = { name: 'antigravity-cli', model_name: 'google/gemini-3-pro', kwargs: {}, skills: [], env: ['GOOGLE_CLOUD_PROJECT'] };

const TB_EXPERIMENTS: ExperimentSeed[] = [
  {
    job: '2026-10-21__09-12-00',
    startedAt: '2026-10-21T09:12:00Z',
    candidate: { fingerprint: 'c1a7d2e90b31', harness: 'claude-code', model: 'claude-opus-4-5', name: 'Claude Code / opus', baseline: true, description: 'Reference harness at high effort.' },
    config: CLAUDE,
    skill: 0.66,
    costPerTrial: 0.92,
  },
  {
    job: '2026-10-22__14-30-00',
    startedAt: '2026-10-22T14:30:00Z',
    candidate: { fingerprint: 'a0de140f77c2', harness: 'reference_harness', model: 'gemini-3-pro', name: 'reference_harness v0.14.0' },
    config: REFERENCE_HARNESS_140,
    skill: 0.55,
    costPerTrial: 0.41,
  },
  {
    job: '2026-10-29__08-05-00',
    startedAt: '2026-10-29T08:05:00Z',
    candidate: { fingerprint: 'a0de142b9e01', harness: 'reference_harness', model: 'gemini-3-pro', name: 'reference_harness v0.14.2 (compaction 167k)', description: 'Compaction at 167k tokens, subagents on.' },
    config: REFERENCE_HARNESS_142,
    skill: 0.68,
    costPerTrial: 0.37,
  },
  {
    job: '2026-10-30__16-40-00',
    startedAt: '2026-10-30T16:40:00Z',
    finished: false,
    candidate: { fingerprint: '9a6f0c1d22e4', harness: 'antigravity', model: 'gemini-3-pro', name: 'Antigravity' },
    config: AGY,
    skill: 0.58,
    infra: 0.12,
    costPerTrial: 0.48,
  },
];

// Demo builds only: the spread reads TB_EXPERIMENTS at load, which would keep it in the hub build.
const SWE_EXPERIMENTS: ExperimentSeed[] = !__ACC_DEMO__ ? [] : [
  { ...TB_EXPERIMENTS[1], job: '2026-10-23__10-00-00', startedAt: '2026-10-23T10:00:00Z', skill: 0.5, candidate: { ...TB_EXPERIMENTS[1].candidate, baseline: true } },
  { ...TB_EXPERIMENTS[2], job: '2026-10-29__11-20-00', startedAt: '2026-10-29T11:20:00Z', skill: 0.53 },
];

const TRIALS_PER_CASE = 3;
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));
const round2 = (x: number) => Math.round(x * 100) / 100;
const TRIAL_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

function trialId(rand: () => number, name: string) {
  let id = '';
  for (let i = 0; i < 7; i++) id += TRIAL_ALPHABET[Math.floor(rand() * TRIAL_ALPHABET.length)];
  return `${name}__${id}`;
}

function steps(c: CaseSeed, passed: boolean, output: string): TrialStep[] {
  return [
    { source: 'user', message: c.input },
    { source: 'agent', message: '', tool_calls: [{ function_name: 'bash', arguments: { command: c.command } }], observation: passed ? 'exit 0' : 'exit 1' },
    { source: 'agent', message: '', tool_calls: [{ function_name: 'bash', arguments: { command: 'bash /tests/run-tests.sh' } }], observation: passed ? 'All tests passed.' : 'FAILED: 1 of the checks did not pass.' },
    { source: 'agent', message: output },
  ];
}

function fixtureRun(dataset: string, cases: CaseSeed[], e: ExperimentSeed, agent: string): EvalRun {
  const rand = seeded(hash(`${agent}|${dataset}|${e.job}|${e.candidate.fingerprint}`));
  const trials: TrialRecord[] = [];
  // A running job has written results for most cases, not all.
  const written = e.finished === false ? cases.slice(0, cases.length - 2) : cases;
  written.forEach((c, ci) => {
    for (let n = 0; n < TRIALS_PER_CASE; n++) {
      const p = sigmoid((e.skill - c.difficulty) * 7);
      const roll = rand();
      const infra = rand() < (e.infra ?? 0);
      const agentError = !infra && rand() < 0.04;
      const passed = !infra && !agentError && roll < p;
      const partial = passed ? 1 : round2(Math.min(0.9, rand() * p * 1.4));
      const seconds = Math.round(90 + rand() * 420 + c.difficulty * 300);
      const output = passed
        ? `Done. ${c.name}: every check in /tests passes. I left a short note in NOTES.md on what changed.`
        : agentError
          ? `I ran out of turns before finishing ${c.name}.`
          : `Stopped on ${c.name}: the last check still fails; see the test output above.`;
      const trial = trialId(rand, c.name);
      trials.push({
        trial,
        case: c.name,
        dataset,
        candidate: e.candidate,
        rewards: infra || agentError ? null : { reward: passed ? 1 : 0, tests_passed: partial },
        exception: infra ? 'EnvironmentStartTimeoutError' : agentError ? 'AgentTimeoutError' : null,
        excluded: null,
        started_at: new Date(Date.parse(e.startedAt) + (ci * TRIALS_PER_CASE + n) * 41_000).toISOString(),
        cost_usd: infra ? 0 : round2(e.costPerTrial * (0.6 + rand() * 0.8)),
        agent_seconds: infra ? 0 : seconds,
        tokens: infra ? { input: 0, output: 0 } : { input: Math.round(40_000 + rand() * 180_000), output: Math.round(2_000 + rand() * 9_000) },
        trajectory_id: `harbor:${e.job}:${trial}`,
        input: c.input,
        output: infra ? undefined : output,
        steps: infra ? undefined : steps(c, passed, output),
        comments: infra || agentError ? undefined : { reward: passed ? 'All verifier checks passed.' : 'At least one verifier check failed.' },
      });
    }
  });
  const finished = e.finished !== false;
  return {
    runId: `harbor-${e.job}-${e.candidate.fingerprint}`,
    state: finished ? 'COMPLETED' : 'RUNNING',
    finished,
    stopped: false,
    evalVerdict: null,
    engine: 'harbor',
    source: 'harbor',
    batchId: e.job,
    experimentName: null,
    jobId: e.job,
    displayName: e.candidate.name ?? null,
    createdAt: e.startedAt,
    finishedAt: finished ? e.startedAt : '',
    started: e.startedAt,
    at: e.startedAt,
    atMs: Date.parse(e.startedAt) || 0,
    location: `gs://agents-cli-evals/${agent}/harbor/${e.job}`,
    incomplete: false,
    isControl: false,
    isGraded: true,
    isLocallyRunnable: false,
    scoringMode: 'graded',
    runnableLocally: false,
    agent: {
      name: agent,
      harness: e.candidate.harness,
      model: e.candidate.model,
    },
    candidate: e.candidate,
    config: e.config,
    code: {},
    dataset: { id: dataset, name: dataset },
    inference: {},
    hasCounts: false,
    counts: { total: 0, passed: 0, failed: 0, errored: 0, infra_excluded: 0 },
    metrics: [],
    metricsByName: new Map(),
    usage: {},
    labels: {
      fingerprint: e.candidate.fingerprint,
      job: e.job,
      ...(e.candidate.baseline ? { baseline: 'true' } : {}),
    },
    links: [],
    userLabels: [],
    topScore: null,
    trials,
    cases: groupTrialsByCase(trials),
  };
}

/** The agents with Harbor results in the fixture. Any other agent has no eval data. */
const FIXTURE_AGENTS: Record<string, { swe: boolean }> = !__ACC_DEMO__ ? {} : INTERNAL_SAMPLE_EVAL_AGENTS;

export function fixtureAgentEvals(agent: string, env: string | null = null): AgentEvals {
  const known = FIXTURE_AGENTS[agent];
  if (!known) return { schema: 'agent-evals/draft', agent, env, runs: [], notes: [] };
  const runs = [
    ...TB_EXPERIMENTS.map((e) => fixtureRun('terminal-bench-fast60', TB_CASES, e, agent)),
    ...(known.swe ? SWE_EXPERIMENTS.map((e) => fixtureRun('swe-bench-lite-8', SWE_CASES, e, agent)) : []),
  ];
  return {
    schema: 'agent-evals/draft',
    agent,
    env,
    runs,
    notes: [],
  };
}
