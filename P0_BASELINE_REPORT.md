# P0 基线报告

## 1. 同步结果

- 规格来源：docs/origami-computation-alignment-v1，HEAD b1227af141f088c1a3159fd3579f6934713a1c91；规格路径为 implementation-plans/origami-computation-alignment-and-completion-v1.md。
- 本地 main 从 d3d4c7ff9e253b596ead9a60423d6554876a2a9a 纯快进到 upstream/main 的 bb6cf851fc5909cc6537e8b426c4c377cfd93742。
- 当前工作分支：feat/origami-computation-workspace，起点同为 bb6cf851fc5909cc6537e8b426c4c377cfd93742。
- origin 为 MichaelCSHN/ori-studio，upstream 为 zacharyfmarion/ori-studio。未 commit、push、建 PR 或删除分支。
- 本报告写入前工作树干净；没有 reset --hard、git clean -fd、覆盖未提交工作或改写 golden。

## 2. 环境与准备

- Node 24.22.2，npm 11.19.1，Rust 1.96.1，wasm-pack 0.13.1。
- npm ci 成功；报告 35 个依赖漏洞（4 low、20 moderate、11 high），未运行 audit fix。
- Chromium 冒烟启动和截图成功；这不代表真实 GPU 验收通过。
- 默认堆 typecheck 发生 OOM；4 GiB 重试以 143 终止，日志末尾为 Terminated，不能记作源码类型检查通过。

## 3. 同步前基线

| 检查 | 结果 | 证据与限制 |
| --- | --- | --- |
| cargo test -p oristudio-cp | 通过，rc=0 | 全部 native cp 测试通过。 |
| cargo test -p oristudio-cp-wasm | 通过，rc=0 | native 命令实际运行 0 个测试，不能替代 wasm-bindgen 浏览器测试。 |
| npm run lint:web | 通过，rc=0 | /tmp/p0-pre2-lint.log。 |
| npm run test:simulator | 失败，rc=1 | 26 文件通过、1 失败、1 跳过；441 passed、3 failed、1 skipped。 |
| 4 GiB typecheck | 终止，rc=143 | /tmp/p0-typecheck4g-now.txt 等记录；不是通过。 |
| npm run test:web | 失败，rc=1 | 1451 文件通过、2 失败、5 跳过；18592 passed、2 failed、1 expected fail、29 skipped，共 18624。 |
| 真实 GPU parity | 失败，rc=1 | /tmp/p0-pre-gpu-parity2.log；180000 ms 超时。 |

同步前 simulator 的三个既有失败均来自 tests/goldenTraces.test.ts：bird-base 最大差 1.434e-18，high-valence 为 7.228e-18，degenerate-zero-area 为 4.583e-19。保留原 golden 和容差，未使用 GOLDEN_WRITE=1。

同步前 web 的两项失败均为性能门槛：diagramLayoutBudget.test.ts 测得 156.475 ms，未小于 100 ms；layerPaneLabels.wasm.test.ts 测得 2.183718 ms，未小于 2.127810 ms。没有放宽预算。

## 4. 磁盘中断与完整重跑

同步后第一轮 cp 和 cp-wasm 都以 101 中止，明确错误为 rustc-LLVM ERROR: IO failure on output stream: No space left on device。这是环境中断，不归为源码测试失败。保留 /tmp/p0-post-diskfull-* 日志。

随后只运行 cargo clean 清构建缓存，删除 17822 个文件并释放 12.5 GiB；未清源码或未跟踪工作。之后通过 /tmp/p0-post-run.sh 从头顺序重跑全部基线。

## 5. 同步后完整基线

| 检查 | 结果 | 证据与限制 |
| --- | --- | --- |
| cargo test -p oristudio-cp | 通过，rc=0 | /tmp/p0-post-cp.log。 |
| cargo test -p oristudio-cp-wasm | 通过，rc=0 | 仍为 0 个 native 测试；/tmp/p0-post-cp-wasm.log。 |
| npm run lint:web | 通过，rc=0 | /tmp/p0-post-lint.log。 |
| npm run test:simulator | 失败，rc=1 | 同样为 26 文件通过、1 失败、1 跳过；441 passed、3 failed、1 skipped，三个 golden 差值未变。 |
| 4 GiB typecheck | 终止，rc=143 | 15:45:22 开始，16:07:10 结束；日志末尾 Terminated。 |
| npm run test:web | 通过，rc=0 | 1454 文件通过、5 跳过；18610 passed、1 expected fail、29 skipped，共 18640；Vitest 用时 1548.43 s。 |
| 真实 GPU parity | 失败，rc=1 | 180000 ms 超时；日志已到 high-valence pull 阶段，未完成全套 parity/shape 验收。 |

同步后 web 没有复现同步前的两项性能失败，但单次转绿不证明性能稳定，更不替代大模型生产构建的渲染／旋转测量。GPU parity 超时也不能推出数值 parity 通过。

总进度、退出码和磁盘信息见 /tmp/p0-post-status.txt 与 /tmp/p0-post-final-summary.txt；失败详情见 /tmp/p0-final-evidence.txt。完整重跑结束时工作树仍干净，磁盘约 90% 已用、剩余 3.3 GiB。

## 6. 阶段门结论

P0 的同步、环境准备和既有基线记录完成，但基线不是全绿。只能进入受控 P1：先审查已有能力，做有回归证据的最小修复，并保留 golden、typecheck、真实 GPU 和性能稳定性问题。不得宣称整个 P1 或系统验收通过，不自动进入 P2。
