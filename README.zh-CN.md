# vmm

[English](README.md) | 简体中文

平台无关的纯 Lin 微型虚拟机（microVM）编排器，正式冻结 `HypervisorBackend` DIP 契约（供 `hvf`、`kvm` 与 `oci-runtime` 消费）。采用严格无环分层 DAG 源码布局，提供带脏页追踪的 `GuestMemory`、ELF64/Mach-O/裸内核加载与解析器、VirtIO MMIO v2 设备族（`VirtioConsole`、`VirtioBlk`、`VirtioNet`、`VirtioRng`）、纯 Lin QMP 与 `icount` RR 账本、QCOW2 头解析与 fail-closed 依赖链校验器、声明式 VM 主机画像以及完整离线 `MockHypervisorBackend`。要求 Lin `>=0.22.0-rc.2`。

## 分层无环 DAG 架构（零循环导入）

```text
Layer 4 (门面层):   vmm               (src/vmm.lin)
                      │
Layer 3 (整机编排): vmm.machine       (src/machine/{microvm,profile}.lin)
                      │
Layer 2 (设备层):   vmm.virtio ───────┐  (src/virtio/{mmio,console,blk,net,rng,bus}.lin)
        (引导层):   vmm.boot ─────────┤  (src/boot/{elf,macho}.lin)
                      │               │
Layer 1 (内存层):   vmm.mem ──────────┤  (src/mem/guest_mem.lin)
        (控制层):   vmm.qmp ──────────┤  (src/qmp/{qmp,qmp_rr}.lin)
        (镜像层):   vmm.qcow2 ────────┘  (src/qcow2/qcow2.lin)
                      │
Layer 0 (叶子层):   vmm.backend          (src/backend/{error,hypervisor,mock}.lin)
```

- **零重复实现**：`VirtioBlk[D]` 直接复用 `lin-community/fs-bare` 的 `BlockDevice` DIP 契约；`VirtioNet[N]` 直接复用 `lin-community/net-bare` 的 `NetDevice` DIP 契约。

## 冻结的 `HypervisorBackend` DIP 契约（`vmm.backend`）

```lin
pub trait HypervisorBackend {
	pub fun Capabilities(self) -> BackendCapabilities
	pub fun CreateVm(var self, config: VmConfig) -> U32 ! VmmError
	pub fun DestroyVm(var self, vmId: U32) -> Unit ! VmmError
	pub fun MapMemory(var self, vmId: U32, mapping: GuestMemMapping, hostBacking: List[U8]) -> Unit ! VmmError
	pub fun UnmapMemory(var self, vmId: U32, slotId: U32) -> Unit ! VmmError
	pub fun CreateVcpu(var self, vmId: U32, vcpuId: U32) -> Unit ! VmmError
	pub fun GetRegs(self, vmId: U32, vcpuId: U32) -> VcpuRegs ! VmmError
	pub fun SetRegs(var self, vmId: U32, vcpuId: U32, regs: VcpuRegs) -> Unit ! VmmError
	pub fun RunVcpu(var self, vmId: U32, vcpuId: U32) -> VcpuExit ! VmmError
	pub fun CompleteMmioRead(var self, vmId: U32, vcpuId: U32, value: U64) -> Unit ! VmmError
	pub fun CompleteIoIn(var self, vmId: U32, vcpuId: U32, value: U64) -> Unit ! VmmError
	pub fun InjectIrq(var self, vmId: U32, irqLine: U32, level: Bool) -> Unit ! VmmError
}
```

`VcpuExit` 完整覆盖 `MmioRead(U64, U8)`、`MmioWrite(U64, U8, U64)`、`IoIn(U16, U8)`、`IoOut(U16, U8, U64)`、`Hlt`、`Shutdown`、`IrqWindow` 与 `Interrupted`。

## 核心特性

- **`GuestMemory`（`vmm.mem`）**：支持连续与稀疏无重叠 GPA 内存区域、防溢出越界检查读写、只读保护以及 4 KiB 页粒度脏页追踪（`TotalDirtyPages`、`ClearDirtyPages`），杜绝越界 panic。
- **VirtIO MMIO v2 与 Split Virtqueue（`vmm.virtio`）**：遵循 OASIS VirtIO 1.2 规范的 MMIO v2 寄存器与 Split Virtqueue 描述符/Avail/Used 环遍历，内置最大链长防死循环保护（`MAX_DESC_CHAIN_LEN = 32`），实现 `VirtioConsole`、`VirtioBlk[D]`（`IN`/`OUT`/`FLUSH`/`GET_ID` 直连 `fs_bare.BlockDevice`）、`VirtioNet[N]`（`virtio_net_hdr_v1` 收发直连 `net_bare.NetDevice`）及 `VirtioRng`。
- **ELF64、Mach-O 32/64/Fat 与裸内核加载器（`vmm.boot`）**：严格校验 ELF64 魔数、位宽、端序、`e_machine`（`x86_64`/`aarch64`/`riscv64`）、Program Header 边界、`p_filesz <= p_memsz`、整数溢出防护与自动 BSS 清零；`0.2.0` 新增纯 Lin Mach-O 32/64 与 Fat Universal 镜像头读取及 `LC_CODE_SIGNATURE`（`0x1d`）检测（`IsMachoMagic`、`ParseMachoHeader`）。
- **QMP JSON 编解码与确定性 `icount` RR 账本（`vmm.qmp`，`0.2.0` 新增）**：纯 Lin QEMU Machine Protocol 编解码器（`ParseQmpGreeting`、`EncodeQmpCommand`、`ParseQmpResponse`）与 `QmpSession` 状态机（覆盖 `qmp_capabilities`、`stop`/`cont`、`query-status`、`query-cpus-fast`、`savevm`/`loadvm`/`delvm`、`screendump`、`quit`），以及用于录制/回放分叉检测的 `IcountLedger`（`Record`、`Compare`、`EncodeJson`、`DecodeJson`）。
- **QCOW2 镜像头与 fail-closed 依赖链校验器（`vmm.qcow2`，`0.2.0` 新增）**：解析大端 QCOW2 v2/v3 头部（`ParseQcow2Header`、`BuildMinimalQcow2Header`），并提供 fail-closed `ValidateBackingChain` 拒绝路径穿越（`..`）、越界绝对路径、循环引用、未知魔数、加密镜像（`cryptMethod != 0`）与超深链条。
- **声明式 VM 主机配置画像（`vmm.machine`，`0.2.0` 新增）**：内置 `macos26-x64`、`macos27-arm64`、`linux-kvm-x64`、`linux-tcg-rr` 画像（`BuiltinVmProfiles`、`FindVmProfile`、`RenderProfilesJson`、`ValidateProfileHost`），支持 `Kvm`/`Hvf`/`Tcg`/`TcgIcount` 与磁盘余量校验。
- **端到端离线 `MockHypervisorBackend`**：直接从已映射的客户机 RAM 中执行合成 ELF64 客户机指令流，无需宿主机虚拟化权限即可完整验证 VirtIO MMIO 探测、基于 `fs-bare` 的块读写刷盘、基于 `net-bare` 的以太网帧双向收发、串口输出、随机数生成及 `Hlt`/`Shutdown` 优雅退出。

## 使用示例

```toml
[dependencies]
vmm = { pkg = "lin-community/vmm", version = "^0.2.0" }
fs_bare = { pkg = "lin-community/fs-bare", version = "^0.1.1" }
net_bare = { pkg = "lin-community/net-bare", version = "^0.1.1" }
```

```lin
import fs_bare
import net_bare
import vmm
import vmm.machine

fun BootMicroVm(disk: fs_bare.MemoryBlockDevice, nic: net_bare.LoopbackNetDevice, elf: Slice[U8]) -> vmm.VmRunReport ! vmm.VmmError {
	var hyp = vmm.MockHypervisorBackend.New()
	let cfg = vmm.VmConfig.Default(vmm.Arch.Aarch64, 256u64 * 1024u64)
	var vm = try machine.MicroVm[vmm.MockHypervisorBackend, fs_bare.MemoryBlockDevice, net_bare.LoopbackNetDevice].New(
		var hyp,
		cfg,
		vmm.DEFAULT_RAM_BASE,
		disk,
		nic,
		42u64,
	)
	_ = try vm.LoadElf64Kernel(elf)
	let rep = try vm.RunVcpu(0u32, 256u64)
	try vm.Destroy()
	.Ok(rep)
}
```

## 基准测试

在 `aarch64-macos`（`lin 0.22.0-rc.1`，纯 Lin，`0 unsafe`，`0` FFI）下运行 `lin bench --opt speed --samples 5 --time 200ms .` 实测结果：

| Benchmark | `0.1.0` 中位数 | `0.1.1` 中位数 | 加速比 | 吞吐量 | B/op | allocs/op |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| `BenchVmmGuestMemRw4K` | `6.4 us` (`1.19 GB/s`) | `2.4 us` | **2.67×** | `3.20 GB/s` | `0 B` | `0` |
| `BenchVmmVirtioBlkRead512` | `46.5 us` (`4.8 KB`, `6 allocs`) | `2.7 us` | **17.2×** | `183.6 MB/s` | `0 B` | `0` |
| `BenchVmmElf64Load` | `3.8 us` (`1020.5 MB/s`) | `944.3 ns` | **4.02×** | `4.04 GB/s` | `0 B` | `0` |
| `BenchVmmVirtioNetTx64` | — | `656.1 ns` | — | `93.0 MB/s` | `0 B` | `0` |

## 跨目标验证

以下 6 个目标均以 `0` 警告通过 `lin check --deny-warnings --include-tests`，并通过 `lin test --no-cache` 与 `lin test --no-cache --race`：
- `native`
- `--target x86_64-linux`
- `--target aarch64-linux`
- `--target x86_64-windows`
- `--target wasm32-wasi`
- `--target js-none`

## 许可证

采用 Apache License 2.0 许可协议，详见 [LICENSE](LICENSE)。
