# Origami computation V1：P1 后续实施计划

## 1. 基线与边界

功能分支为 feat/origami-computation-workspace，基线 bb6cf851fc5909cc6537e8b426c4c377cfd93742。审查结论见根目录 P1_EXISTING_CAPABILITIES_AUDIT.md，同步和既有红色基线见 P0_BASELINE_REPORT.md。

本计划只安排 P1 收尾及其直接前置验证，不提前实现 P2 的 Computed/Simulated 初值传递，也不进入 P3 Bar-and-Hinge。三维运动学、局部折角求解和动态模拟继续保持独立。

不重写已有 folding3d、solve_fold_angles、foldedFigureOrbitGesture、ReferenceSolver 或 WebglSolver。任何修复先证明缺陷，再做最小修改；不得改写 golden、放宽容差、删除测试或用 GOLDEN_WRITE=1 消除失败。

## 2. 本轮已纳入的小修复

### 2.1 环闭合诊断

对象：crates/oristudio-cp/src/folding3d.rs 与 crates/oristudio-cp/tests/folding3d.rs。

修改：LoopNotClosed 同时报告平移和旋转；现有四种角度组合的两种遍历顺序均断言诊断包含 0 units 和实际 rotation_radians。

验收：focused Rust 测试、cargo test -p oristudio-cp、格式检查。该修复不改变准入阈值或放置结果。

### 2.2 折角候选的预览/提交一致性

对象：apps/web/src/cp-workspace/foldAngleSolve/useVertexSolve.ts，新增 useVertexSolve.test.tsx。

修改：每份 SolvedPreview 记录 lineIds 与 candidate index 组成的身份；身份不匹配时 segments、replacedLineIds、option 均不可见，apply 直接拒绝。使用 deferred promise 覆盖新分支尚未返回的窗口，不增加依赖。

验收：focused Vitest、相关 foldAngleSolve 测试、4 GiB typecheck、web 全套测试和 lint。

### 2.3 GPU 验收不得假绿色

对象：packages/origami-simulator/bench/gpuParity.bench.ts 与 gpuStability.bench.ts。

修改：parity 按 bench/fixtures.ts 的非 degenerate fixture、两个 integrator、pinned 状态和 STEP_COUNTS 生成精确 key；render、pull、shape  同样 检查完整性。stability 检查 12 个普通后端组合、2 个 pinned 和 2 个 pulled，共 16 行。任何 row.error、pageErrors、缺失或重复场景都失败。

验收：分别运行 bench:gpu-parity 和 bench:gpu-stability。保留 180000 ms 与 900000 ms 原时限；超时、数值失败或浏览器错误均记为红色，不靠过滤或延长时间掩盖。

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

状态：已实现但有缺陷。

1. 先运行强化后的 parity，保存全部行和真实退出码；若超时，定位到最后完成的 parity/render/pull/shape 阶段，不声称通过。
2. 运行 16 场景 stability，分别记录 reference 与 webgl2 的 firstBadKind、firstBadStep、maxStrainSeen 和 timeStepScale。
3. 将 GPU nonfinite 与 CPU 共有的物理 strain 失稳分开；只有有独立数值依据时才修改求解器。
4. 对 bird-base、high-valence、degenerate-zero-area 的 golden 残差做独立调查，保留原 golden 和容差，先确定变更来源再决定是否属于合法基线更新。

完成条件：parity/stability 的真实 Chromium 运行全部完成且无错误，或保留明确红色并列出阻塞；任何求解器数值修改必须有针对性独立测试。

## 4. 回归与交付顺序

1. focused Rust 与 hook 测试。
2. cargo test -p oristudio-cp 和 cargo test -p oristudio-cp-wasm；后者 0 个 native 测试必须注明，不替代 wasm-bindgen 浏览器测试。
3. npm run test:simulator。
4. NODE_OPTIONS=--max-old-space-size=4096 npm run typecheck:web。
5. npm run lint:web 与 npm run test:web，性能测试不与其他重任务并发。
6. 真实 bench:gpu-parity 和 bench:gpu-stability。
7. git diff --check、git status，更新 P0/P1 报告的实际数字和日志路径。

每步记录命令、commit、退出码和测试数。环境失败与源码失败分开；不能将同步前已有失败归因于本轮修复，也不能用基线红色证明新修改安全。

## 5. 阶段门

只有审查矩阵、必要修复、可重复测试和后续计划都已交付，才能称 P1 审查完成。真实 GPU 或既有数值门槛仍红时，可以完成“受控 P1 审查与最小修复”，但不得宣称整个系统验收通过。

本计划不自动进入 P2。P2 开始前需另行确认工作区保护、三维输出与动态输入的坐标/单位/层序映射，以及原规格要求的 NaN 防护；不在本阶段预先假定映射正确。
