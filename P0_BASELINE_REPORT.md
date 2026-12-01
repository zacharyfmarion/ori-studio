# P0 基线报告

## 1. 同步结果

- 规格来源：docs/origami-computation-alignment-v1，HEAD b1227af141f088c1a3159fd3579f6934713a1c91；规格路径为 implementation-plans/origami-computation-alignment-and-completion-v1.md。
- 本地 main 从 d3d4c7ff9e253b596ead9a60423d6554876a2a9a 纯快进到 upstream/main 的 bb6cf851fc5909cc6537e8b426c4c377cfd93742。
- 当前工作分支：feat/origami-computation-workspace，起点同为 bb6cf851fc5909cc6537e8b426c4c377cfd93742。
- origin 为 MichaelCSHN/ori-studio，upstream 为 zacharyfmarion/ori-studio。P0 基线执行时未 commit、push、建 PR 或删除分支；上一轮随后已完成 08cf189771bd17eb8bd3beb93504737b021a635d（Add origami computation baseline and P1 safeguards）的提交和推送。本轮第二轮 P1 修改尚未提交或推送。
- P0 基线首次写入前工作树干净；全程没有 reset --hard、git clean -fd、覆盖未提交工作或改写 golden。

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

## 7. 第二轮 P1 最小修复后的回归（2026-12-01）
本轮 HEAD 为 08cf189771bd17eb8bd3beb93504737b021a635d，工作分支为 feat/origami-computation-workspace。范围只包括折角预览候选身份与异步有效性、GPU parity/stability 非有限值检测与失稳对拍、针对性测试和回归；未进入 P2、P3，未改写 golden、放宽容差或删除测试。

### 针对性测试
| 命令 | 结果 | 证据 |
| --- | --- | --- |
| npm --workspace @treemaker/origami-simulator exec -- vitest run tests/gpuAcceptance.test.ts | rc=0；1 文件、13 tests passed；Vitest 272 ms | /tmp/round2-postreview-focused-gpu.log |
| npm --workspace @treemaker/web exec -- vitest run src/cp-workspace/foldAngleSolve/useVertexSolve.test.tsx | rc=0；1 文件、7 tests passed；Vitest 3.09 s | /tmp/round2-same-batch-postfix-result.txt |
| npm --workspace @treemaker/web exec -- vitest run src/cp-workspace/foldAngleSolve | rc=0；3 文件、25 tests passed；Vitest 4.20 s | /tmp/round2-postreview-focused-foldangles.log |

最终差异审阅发现旧 apply 闭包可在同一批次 step() 或新 begin() 后绕过失效。修复为 SolvedPreview 同时记录 operationId/requestId，step 同步递增 request 并清空旧 preview，apply 在首次 execute 前无 await 地核对候选、文档版本和两个失效序号。新增的同批次 step/begin 两项回归在修复前实际为 rc=1、2 failed／5 passed，证明能捕获问题；修复后单文件 7 项全部通过。证据为 /tmp/round2-same-batch-prefix.log、/tmp/round2-same-batch-prefix-result.txt 和 /tmp/round2-same-batch-postfix-result.txt。

此前首轮全量尝试的未完成结果不采用；以下以最终审阅后串行全量运行为准。运行期间未修改源码，性能与真实 GPU 未并发。

### 最终串行全量回归
| 检查 | 实际结果 | 证据与限制 |
| --- | --- | --- |
| cargo test -p oristudio-cp | rc=0；1167 passed、0 failed、0 ignored；脚本 13 s | /tmp/round2-postreview-cp.log |
| cargo test -p oristudio-cp-wasm | rc=0；三条 test result 均为 0 个 native 测试；脚本 2 s | /tmp/round2-postreview-cp-wasm.log；不能据此宣称 WASM 行为已覆盖 |
| npm run test:simulator | rc=1；27 文件通过、1 失败、1 跳过，共 29；454 passed、3 failed、1 skipped，共 458；Vitest 45.89 s，脚本 46 s | /tmp/round2-postreview-simulator.log；新增 13 项 gpuAcceptance 测试通过，既有三个 golden 仍失败 |
| 4 GiB typecheck | rc=143；脚本 383 s；日志第 144 行为 Terminated | /tmp/round2-postreview-typecheck.log；不能记作类型检查通过 |
| npm run lint:web | rc=0；脚本 132 s | /tmp/round2-postreview-lint.log |
| npm run test:web | rc=0；1455 文件通过、5 跳过，共 1460；18617 passed、1 expected fail、29 skipped，共 18647；Vitest 1710.06 s，脚本 2053 s | /tmp/round2-postreview-web.log |
| 真实 GPU parity | rc=1；1 文件、1 test failed；180000 ms 超时，Vitest 181.22 s，脚本 183 s | /tmp/round2-postreview-gpu-parity.log；最后输出推进到 high-valence verlet released，未完成全套 parity/render/pull/shape 验收 |
| 真实 GPU stability | rc=1；1 文件、1 test failed；Vitest 381.12 s，脚本 382 s | /tmp/round2-postreview-gpu-stability.log；强化对拍捕获 lamprey-segment 两组后端失稳不一致，共四条诊断 |
三个既有 golden 差值仍为 bird-base 1.434e-18、high-valence 7.228e-18、degenerate-zero-area 4.583e-19。stability 的具体红色为：lamprey-segment、euler、timeStepScale=0.5、非 pinned/pulled 时 reference 在 7400 步报告 strain 而 webgl2 未报告；lamprey-segment、verlet、timeStepScale=0.35、非 pinned/pulled 时 webgl2 在 6000 步报告 strain 而 reference 未报告。不得回退或放松新门槛来消除这些结果。
本轮 web 全套通过，diagramLayoutBudget.test.ts 与 layerPaneLabels.wasm.test.ts 未再次失败；但历史同步前两项性能失败、同步后未复现的事实仍不能推出性能稳定，也不替代大模型生产路径测量。总状态与磁盘记录见 /tmp/round2-postreview-status.txt，完成标记为 /tmp/round2-postreview-all.done；结束时磁盘约 88% 已用、剩余 3.6 GiB。本轮 P1 最小修复及回归已执行，但系统验收未通过。
