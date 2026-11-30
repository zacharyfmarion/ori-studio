# P1 现有计算能力审查

## 范围与判据

审查基线为 feat/origami-computation-workspace，起点 bb6cf851fc5909cc6537e8b426c4c377cfd93742；规格来自 docs/origami-computation-alignment-v1 的 implementation-plans/origami-computation-alignment-and-completion-v1.md。本文只覆盖 P1，不把 P2 的 Computed/Simulated 整合或 P3 结构力学混入本轮。

三种计算语义必须保持独立：三维运动学负责几何放置与闭合，局部折角求解负责单顶点未知角，动态模拟负责时间积分。局部三折角求解不是整个折痕网络的全局一致求解。

状态严格使用规格书六类。“已实现且通过”只用于有本轮测试或直接回归证据的条目；只读到实现而没有完成相应运行验证的条目，不写成通过。

## 审查矩阵

### A. 三维运动学

| 功能 | 状态 | 代码、测试与结论 |
| --- | --- | --- |
| 非树对偶邻接的 LoopGap 检查 | 部分实现 | crates/oristudio-cp/src/folding3d/placement.rs 在放置时累计非树邻接误差；crates/oristudio-cp/tests/folding3d.rs 以同一环按 90/20、90/179、150/30、90/91 度两种顺序折叠并验证拒绝。现有多环样例仍不足以覆盖多孔纸面和多个独立全局环，列入后续 fixture。 |
| 旋转和平移双门槛准入 | 已实现且通过 | crates/oristudio-cp/src/folding3d.rs、folding3d/admit.rs 和 placement.rs 同时保留 gap_offset 与 gap_radians；上述环测试包含平移为零而旋转不闭合的情况。P0 的 cargo test -p oristudio-cp 通过。 |
| LoopNotClosed 诊断 | 已实现但有缺陷 | 原 Display 只输出 gap_offset，旋转-only 拒绝会显示 0 units。本轮改为同时输出 units 与 radians，并在现有环参数化测试中逐项断言保留实际旋转值；结果以本轮 focused/cp 日志为准。 |
| 近 180 度折痕吸附 | 已实现且通过 | folding3d/placement.rs 与 folding3d.rs 实现近平折痕吸附，crates/oristudio-cp/tests/folding3d.rs 覆盖近 180 度及非近平角度；没有通过放宽容差消除失败。 |
| 吸附只作用于检查副本 | 已实现且通过 | placement.rs 的吸附用于闭合检查副本，不回写共享输入顶点；folding3d.rs 测试同时检查吸附效果和原始坐标不变。 |
| 不同面片的独立坐标记录 | 已实现且通过 | folding3d/model.rs 的 face_points 按面片保存坐标，未以共享顶点平均掩盖 LoopGap；folding3d.rs 的放置及非平折叠测试覆盖该约定。 |
| 面片位姿与四元数顶点闭合约定 | 已实现且通过 | crates/oristudio-cp/src/checks_spatial.rs、solve_spatial.rs 与 folding3d/placement.rs 使用同一空间向量约定；P0 cp 中 checks_spatial、solve_spatial、folding3d 测试通过。 |
| 复杂拓扑、跨平面耦合与层序 | 部分实现 | folding3d/constraints.rs、overlap.rs、order.rs 及对应测试已覆盖跨平面 coupling、重叠和层序搜索；prism_60.fold、tube.fold、nested_tongue.fold、bridge_tuck.fold 的稳定 committed 证据仍待补齐，不能外推为所有复杂拓扑通过。 |
| 未知折角的明确拒绝 | 部分实现 | 求解与准入路径已有 VertexIndeterminate 等拒绝类型，但准入边界的直接单元测试不足；后续先补 VertexIndeterminate 直接测试，再决定是否改算法。 |

### B. 折角编辑与局部求解

| 功能 | 状态 | 代码、测试与结论 |
| --- | --- | --- |
| 单折痕补全 | 已实现且通过 | crates/oristudio-cp/src/solve_fold_angles.rs 及 crates/oristudio-cp/tests 中相应求解测试由 P0 cp 覆盖。 |
| 三折角解析解与数值补充 | 已实现且通过 | solve_fold_angles.rs 保持解析候选与数值补充阶段分离，求解测试由 P0 cp 覆盖；没有重写为全局网络求解。 |
| 奇异与连续解族 | 部分实现 | 当前能报告部分不确定/奇异情形，但 rank、零空间维数和连续族的数学判定及其独立数值验证仍需完善；不得把候选数量当作秩的替代。 |
| 多分支结果与分支切换 | 已实现但有缺陷 | apps/web/src/cp-workspace/foldAngleSolve/useVertexSolve.ts 原有候选切换和预览；step 后新 preview 未返回时，旧 solved.segments 会与新 candidate index 共存，Apply 可错配提交。本轮加入 lineIds/index 身份 key、隐藏错配预览并拒绝错配 apply，新增 useVertexSolve.test.tsx 的 deferred-promise 回归；结果以 focused/web 日志为准。 |
| 孤立解、连续族与混合结果 UI | 部分实现 | 当前候选下拉框能表达离散分支，但不能证明 rank、零空间维数或连续族已穷举；mixed isolated/family UI 与独立数值分类验证列入 P1-B。 |
| 方向 hint 与量化约束 | 部分实现 | 现有离散候选不等于方向 hint 已被求解器消费。M/V、方向 hint 和折角量化的约束顺序及假拒绝回归仍待实现。 |
| 求解历史与取消 | 部分实现 | begin、step、apply、cancel 已有交互路径，但专门的原子 undo/redo 操作序列回归不足；后续复用项目历史机制，不另建旁路历史。 |
| 邻接传播与全局一致性 | 未实现 | 当前局部单顶点求解不能描述成整个折痕网络的全局求解。局部传播先做可解释约束；全局变量、残差、奇异性与失败语义需独立设计评审。 |

### C. 三维显示

| 功能 | 状态 | 代码、测试与结论 |
| --- | --- | --- |
| 自由 Orbit 与投影 | 已实现且通过 | foldedFigureOrbitGesture 及现有显示回归由 P0 web 覆盖；不重写已有 Orbit。同步前 web 的两项性能失败已分别记录，同步后未复现；不能据此宣称大模型 Orbit 已通过。 |
| 模型、结果与相机状态恢复 | 部分实现 | 已有持久化和重开水合路径，但 handle:null 的关闭、重开、结果切换与相机恢复组合仍缺直接回归，列入 P1-C。 |
| 空间面片选取 | 部分实现 | pickSpatialMesh 有实现和底层测试线索，但生产调用点及正常／orbit 后相机状态下的端到端选取仍需核验；函数存在不等于用户功能完成。 |
| 大模型生产性能 | 需要进一步研究 | 同步前 web 的 diagramLayoutBudget 与 layerPaneLabels.wasm 性能门槛失败、同步后未复现；它们不替代大模型生产构建的渲染／旋转测量。后续记录 fixture、viewport、浏览器、样本数、中位数和离散程度，不放宽预算。 |

### D. 动态模拟

| 功能 | 状态 | 代码、测试与结论 |
| --- | --- | --- |
| ReferenceSolver 与 WebglSolver | 已实现但有缺陷 | packages/origami-simulator 保留参考与 WebGL 求解器；P0 simulator 为 441 passed、3 failed、1 skipped，bird-base、high-valence、degenerate-zero-area 的 golden 残差仍红，不重写求解器或改写 golden 消除失败。 |
| Euler/Verlet、pin、pull 与形状检查 | 部分实现 | CPU 测试和 harness 场景已存在，但真实 GPU 全场景没有形成通过证据；必须分别验证 integrator、pinned、pull 阶段和 shape，而非只检查部分成功行。 |
| GPU parity/stability 验收门槛 | 已实现但有缺陷 | bench/gpuParity.bench.ts 与 gpuStability.bench.ts 原逻辑过滤 error 行、只要求部分成功，pageErrors 只打印。本轮改为按 fixture/integrator/pinned/steps 等精确 key 检查缺失、重复和错误，并让 pageErrors 失败；不延长原时限。 |
| 长时稳定性与失稳分类 | 需要进一步研究 | 同步前后真实 GPU parity 均在 180000 ms 超时；需要以强化后的实际运行定位最后阶段，并区分 GPU nonfinite 与 CPU 共有的物理 strain 失稳。超时不得记为通过。 |

## 审查结论与阶段边界

本轮可以交付“受控 P1 审查与最小修复”，不等于整个折纸计算系统验收通过。P0 的 golden、性能、typecheck 和真实 GPU 红色或未完成项必须原样保留；P1 修改需另跑 focused 与全套回归，不能用既有失败证明新修改安全。

P1-A 至 P1-D 的未完成事项见 implementation-plans/origami-computation-alignment-v1-p1-followup.md。本阶段不进入 P2，不预先假定 Computed/Simulated 的坐标、单位、层序映射正确，也不进入 P3 Bar-and-Hinge。
