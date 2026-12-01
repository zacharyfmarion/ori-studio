# Origami computation V1：P1 后续实施计划

## 1. 基线与边界
本轮第二轮修复与最终回归的 HEAD 为 08cf189771bd17eb8bd3beb93504737b021a635d，分支为 feat/origami-computation-workspace；本轮修改尚未 commit/push。

功能分支为 feat/origami-computation-workspace，基线 bb6cf851fc5909cc6537e8b426c4c377cfd93742。审查结论见根目录 P1_EXISTING_CAPABILITIES_AUDIT.md，同步和既有红色基线见 P0_BASELINE_REPORT.md。

本计划只安排 P1 收尾及其直接前置验证，不提前实现 P2 的 Computed/Simulated 初值传递，也不进入 P3 Bar-and-Hinge。三维运动学、局部折角求解和动态模拟继续保持独立。

不重写已有 folding3d、solve_fold_angles、foldedFigureOrbitGesture、ReferenceSolver 或 WebglSolver。任何修复先证明缺陷，再做最小修改；不得改写 golden、放宽容差、删除测试或用 GOLDEN_WRITE=1 消除失败。

## 2. 本轮已纳入的小修复

### 2.1 环闭合诊断

对象：crates/oristudio-cp/src/folding3d.rs 与 crates/oristudio-cp/tests/folding3d.rs。

修改：LoopNotClosed 同时报告平移和旋转；现有四种角度组合的两种遍历顺序均断言诊断包含 0 units 和实际 rotation_radians。

验收：focused Rust 测试、cargo test -p oristudio-cp、格式检查。该修复不改变准入阈值或放置结果。

### 2.2 折角候选的预览/提交一致性
对象：apps/web/src/cp-workspace/foldAngleSolve/useVertexSolve.ts 与 useVertexSolve.test.tsx。

修改：每份 SolvedPreview 记录 lineIds、candidate index、documentVersion、operationId 和 requestId。分离的 operation/request ref 使 begin、cancel、文档变化和单次 preview 可独立失效；乱序 begin 不得覆盖新 review。step 同步递增 request、清空旧 preview，再更新 review；旧 segments、replacedLineIds、option 在新 preview 未返回或返回 null 时均不可见。apply 在首次 execute 前无 await 地核对候选 key、文档版本和两个失效序号，从而同时关闭跨异步与同一批次 step/begin 后旧闭包提交的窗口。render 不读取 ref。

验收：7 项 hook 回归覆盖 deferred step、乱序 begin、pending begin 后 cancel、pending begin 后文档变化、step 后 null，以及同批次 step/begin 后旧 apply。新增同批次两项在修复前实际为 rc=1、2 failed／5 passed，修复后单文件 7 tests 通过；foldAngleSolve 3 文件 25 tests 及最终 web 全套均通过。没有增加依赖，也没有把局部三折角求解描述成全局网络求解。

### 2.3 GPU 验收不得假绿色
对象：packages/origami-simulator/bench/gpuParityHarness/main.ts、gpuParity.bench.ts、gpuStability.bench.ts，以及新增 bench/gpuAcceptance.ts、tests/gpuAcceptance.test.ts。

修改：保留按实际 FIXTURES、integrator、pinned、STEP_COUNTS 和 timeStepScale 的精确 key、缺失/重复/row.error/pageErrors 门槛。compareFinitePositions 拒绝位置数组中的非有限值和长度错配；findNonFiniteNumbers 检查普通数组、typed array 与嵌套返回行；harness 将 texture 非有限值记为 firstBadKind=nonfinite。parity 对 parity/render/pull/shape 所有返回行检查非有限值。stability 按 fixture/integrator/timeStepScale/pinned/pulled 配对 webgl2/reference，拒绝缺失、重复、任一端 nonfinite、单向 strain 失稳以及非双方 strain 时的 firstBadStep 不一致；双方均为 strain 时允许不同失稳步号。

验收：gpuAcceptance 1 文件 13 tests 通过并进入 simulator 全套。真实 parity/stability 分别保留 180000 ms 与 900000 ms 上限；parity 实际超时，stability 实际捕获后端失稳不一致，均记红，不靠过滤、延长时间或放松比较掩盖。

## 3. 后续工作包

### P1-A：运动学拓扑与拒绝证据

状态：部分实现。

1. 在 crates/oristudio-cp/tests/fixtures 或现有 fixture 目录中增加最小多孔纸面和两个独立全局环；每个样例记录预期 LoopGap，而非只断言成功/失败。
2. 增加一个 committed 的稳定平移-only 拒绝样例，与现有旋转-only 环互补；不得通过平均共享顶点消除误差。
3. 为 VertexIndeterminate 增加直接准入测试，覆盖未知折角、可判定边界及拒绝消息。
4. 分别运行 prism_60.fold、tube.fold、nested_tongue.fold、bridge_tuck.fold；先记录结果和数值残差，再把稳定、可重复的样例固化为测试。不能以文件存在代替通过。

完成条件：cargo test -p oristudio-cp 全绿；多环、平移-only 和 VertexIndeterminate 有独立回归；四个复杂样例逐一有结果，不稳定的明确列为需要进一步研究。

### P1-B：局部求解的分类、传播与历史

状态：部分实现；全局网络求解在本轮明确延期到独立设计评审。

1. 先用小型可解析顶点定义 Jacobian/约束矩阵、rank、零空间维数和容差来源，独立数值验证孤立解、连续族、奇异与不一致之间的区别。
2. 将 isolated 与 continuous family 作为不同结果类型；设计 mixed isolated/family UI，不能只用候选下拉框暗示连续族已穷举。
3. 明确 M/V、方向 hint 和折角量化对连续族的约束顺序，避免量化后才检查方向造成假拒绝。
4. 为 begin、step、apply、cancel、传播提交的 undo/redo 操作序列补原子性测试，复用项目历史机制。
5. 邻接传播先限定为可解释的局部约束；若目标变为整个折痕网络一致求解，另写全局变量、约束、残差、奇异性及失败语义设计，不改称当前三折角函数为全局求解器。

完成条件：每种分类有独立数值测试；UI 对孤立/连续/混合结果无歧义；历史回归通过；文档明确局部与全局边界。数学分类未证明前，状态保持需要进一步研究，不写算法完成。

### P1-C：三维显示的生产路径

状态：自由旋转已实现且通过；其余按审查矩阵处理。

1. 为 handle:null 的模型关闭、重开、结果切换和相机恢复增加回归，确认不会丢失或串用状态。
2. 追踪 pickSpatialMesh 的生产调用点，在正常与 orbit 后相机状态下验证面片选取；若该函数无生产调用，不把它计为用户功能完成。
3. 在无并发测试的生产构建上复测大模型渲染与旋转，记录 fixture、viewport、浏览器、样本数、中位数和离散程度。
4. 保持现有 Orbit 和投影实现；只有实测证明瓶颈后才做局部优化。

完成条件：重开与选取有端到端证据；生产性能报告可复现；同步前 diagramLayoutBudget 和 layerPaneLabels.wasm 性能失败单独关闭或保留，不放宽预算。

### P1-D：动态模拟的数值与失稳诊断
状态：门槛最小修复已完成针对性回归；真实 GPU 与既有数值验收仍红。

本轮新增有限值比较与递归非有限值诊断，将 texture 非有限值纳入 harness 的 nonfinite 分类，并对 stability 两端按完整场景 key 对拍。tests/gpuAcceptance.test.ts 的 13 项测试覆盖有限/非有限位置、数组与 typed array、循环引用、缺失/重复配对、任一端 nonfinite、单向 strain 和双方 strain 的步号语义。

最终真实 GPU parity 为 rc=1，180000 ms 超时，Vitest 181.22 s，最后输出推进到 high-valence verlet released，未完成全套检查。stability 为 rc=1，Vitest 381.12 s；lamprey-segment euler/ts=0.5 仅 reference 在 7400 步报告 strain，verlet/ts=0.35 仅 webgl2 在 6000 步报告 strain。后续应独立定位这些后端差异和既有 golden 残差，不重写求解器、不改写 golden、不放宽容差。

## 4. 回归与交付顺序
每步记录命令、commit、退出码和测试数。环境失败与源码失败分开；不能将同步前已有失败归因于本轮修复，也不能用基线红色证明新修改安全。

### 4.1 本轮针对性测试
| 命令 | rc | 测试数与耗时 | 日志 |
| --- | --- | --- | --- |
| npm --workspace @treemaker/origami-simulator exec -- vitest run tests/gpuAcceptance.test.ts | 0 | 1 文件、13 passed；272 ms | /tmp/round2-postreview-focused-gpu.log |
| npm --workspace @treemaker/web exec -- vitest run src/cp-workspace/foldAngleSolve/useVertexSolve.test.tsx | 0 | 1 文件、7 passed；3.09 s | /tmp/round2-same-batch-postfix-result.txt |
| npm --workspace @treemaker/web exec -- vitest run src/cp-workspace/foldAngleSolve | 0 | 3 文件、25 passed；4.20 s | /tmp/round2-postreview-focused-foldangles.log |

同批次 step/begin 两项在修复前实际为 rc=1、2 failed／5 passed，修复后 7 项通过；前后证据分别为 /tmp/round2-same-batch-prefix.log、/tmp/round2-same-batch-prefix-result.txt 与 /tmp/round2-same-batch-postfix-result.txt。

### 4.2 本轮最终串行全套回归
| 命令/检查 | rc | 实际结果 | 日志 |
| --- | --- | --- | --- |
| cargo test -p oristudio-cp | 0 | 1167 passed、0 failed、0 ignored；脚本 13 s | /tmp/round2-postreview-cp.log |
| cargo test -p oristudio-cp-wasm | 0 | 三条 test result 均为 0 个 native 测试；脚本 2 s | /tmp/round2-postreview-cp-wasm.log |
| npm run test:simulator | 1 | 27 文件通过、1 失败、1 跳过；454 passed、3 failed、1 skipped；Vitest 45.89 s，脚本 46 s | /tmp/round2-postreview-simulator.log |
| NODE_OPTIONS=--max-old-space-size=4096 npm run typecheck:web | 143 | 脚本 383 s；日志第 144 行为 Terminated；不是通过 | /tmp/round2-postreview-typecheck.log |
| npm run lint:web | 0 | 脚本 132 s | /tmp/round2-postreview-lint.log |
| npm run test:web | 0 | 1455 文件通过、5 跳过；18617 passed、1 expected fail、29 skipped；Vitest 1710.06 s，脚本 2053 s | /tmp/round2-postreview-web.log |
| npm --workspace @treemaker/origami-simulator run bench:gpu-parity | 1 | 1 test failed；180000 ms 超时，Vitest 181.22 s；最后输出 high-valence verlet released，全套未完成 | /tmp/round2-postreview-gpu-parity.log |
| npm --workspace @treemaker/origami-simulator run bench:gpu-stability | 1 | 1 test failed；四条 lamprey-segment 后端失稳对拍诊断；Vitest 381.12 s，脚本 382 s | /tmp/round2-postreview-gpu-stability.log |
simulator 的三个 golden 差值为 bird-base 1.434e-18、high-valence 7.228e-18、degenerate-zero-area 4.583e-19；新增 13 项 helper 测试已在全套中通过。web 本轮未再次复现历史两项性能失败，但单次通过不证明性能稳定。总进度为 /tmp/round2-postreview-status.txt，完成标记为 /tmp/round2-postreview-all.done；性能与真实 GPU 没有并发运行，结束时磁盘约 88% 已用、剩余 3.6 GiB。
## 5. 阶段门

只有审查矩阵、必要修复、可重复测试和后续计划都已交付，才能称 P1 审查完成。真实 GPU 或既有数值门槛仍红时，可以完成“受控 P1 审查与最小修复”，但不得宣称整个系统验收通过。

本计划不自动进入 P2。P2 开始前需另行确认工作区保护、三维输出与动态输入的坐标/单位/层序映射，以及原规格要求的 NaN 防护；不在本阶段预先假定映射正确。
