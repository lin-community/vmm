# vmm

English | [简体中文](README.zh-CN.md)

Platform-agnostic pure-Lin microVM orchestrator that freezes the `HypervisorBackend` DIP contract (consumed by `hvf`, `kvm`, and `oci-runtime`), featuring a strictly acyclic layered DAG architecture, `GuestMemory` with dirty-page tracking, an ELF64/Mach-O/raw-kernel boot loader & inspector, VirtIO MMIO v2 devices (`VirtioConsole`, `VirtioBlk`, `VirtioNet`, `VirtioRng`), pure-Lin QMP + `icount` RR codec, QCOW2 header/backing-chain validator, declarative VM profiles, and an offline `MockHypervisorBackend`. Requires Lin `>=0.22.0-rc.2`.

## Layered Acyclic DAG Architecture (`0` Import Cycles)

```text
Layer 4 (facade):  vmm               (src/vmm.lin)
                     │
Layer 3 (machine): vmm.machine       (src/machine/{microvm,profile}.lin)
                     │
Layer 2 (devices): vmm.virtio ───────┐  (src/virtio/{mmio,console,blk,net,rng,bus}.lin)
        (boot):    vmm.boot ─────────┤  (src/boot/{elf,macho}.lin)
                     │               │
Layer 1 (memory):  vmm.mem ──────────┤  (src/mem/guest_mem.lin)
        (control): vmm.qmp ──────────┤  (src/qmp/{qmp,qmp_rr}.lin)
        (images):  vmm.qcow2 ────────┘  (src/qcow2/qcow2.lin)
                     │
Layer 0 (leaf):    vmm.backend          (src/backend/{error,hypervisor,mock}.lin)
```

- **Zero Duplication**: `VirtioBlk[D]` directly reuses `lin-community/fs-bare`'s `BlockDevice` DIP trait, and `VirtioNet[N]` directly reuses `lin-community/net-bare`'s `NetDevice` DIP trait.

## Frozen `HypervisorBackend` DIP Contract (`vmm.backend`)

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

`VcpuExit` covers `MmioRead(U64, U8)`, `MmioWrite(U64, U8, U64)`, `IoIn(U16, U8)`, `IoOut(U16, U8, U64)`, `Hlt`, `Shutdown`, `IrqWindow`, and `Interrupted`.

## Features

- **`GuestMemory` (`vmm.mem`)**: Contiguous and sparse non-overlapping GPA regions, overflow-safe bounds-checked reads/writes, read-only enforcement, and 4 KiB page-granular dirty-page tracking (`TotalDirtyPages`, `ClearDirtyPages`) with zero OOB panics.
- **VirtIO MMIO v2 + Split Virtqueues (`vmm.virtio`)**: Spec-compliant VirtIO 1.2 MMIO v2 register bank and split virtqueue descriptor/avail/used ring walker with strict cycle/chain-length (`MAX_DESC_CHAIN_LEN = 32`) DoS protection, driving `VirtioConsole`, `VirtioBlk[D]` (`IN`/`OUT`/`FLUSH`/`GET_ID` over `fs_bare.BlockDevice`), `VirtioNet[N]` (`virtio_net_hdr_v1` RX/TX over `net_bare.NetDevice`), and `VirtioRng`.
- **ELF64, Mach-O 32/64/Fat & Raw Kernel Loader (`vmm.boot`)**: Strict validation of ELF64 magic, class, endianness, `e_machine` (`x86_64`, `aarch64`, `riscv64`), program header bounds, `p_filesz <= p_memsz`, overflow checks, automatic BSS zero-fill, plus pure-Lin Mach-O 32/64 & Fat Universal Binary header inspection with `LC_CODE_SIGNATURE` (`0x1d`) detection (`IsMachoMagic`, `ParseMachoHeader`).
- **QMP JSON Codec & Deterministic `icount` RR Ledger (`vmm.qmp`, new in `0.2.0`)**: Pure-Lin QEMU Machine Protocol codec (`ParseQmpGreeting`, `EncodeQmpCommand`, `ParseQmpResponse`) and `QmpSession` state machine covering `qmp_capabilities`, `stop`/`cont`, `query-status`, `query-cpus-fast`, `savevm`/`loadvm`/`delvm`, `screendump`, and `quit`, paired with `IcountLedger` (`Record`, `Compare`, `EncodeJson`, `DecodeJson`) for deterministic record/replay divergence checks.
- **QCOW2 Header Parser & Fail-Closed Backing-Chain Validator (`vmm.qcow2`, new in `0.2.0`)**: Parses big-endian QCOW2 v2/v3 headers (`ParseQcow2Header`, `BuildMinimalQcow2Header`) and enforces fail-closed `ValidateBackingChain` rejecting path traversal (`..`), absolute base-dir escapes, cycles, unknown magic, encrypted images (`cryptMethod != 0`), and excessive depth.
- **Declarative VM Machine Profiles (`vmm.machine`, new in `0.2.0`)**: Built-in `macos26-x64`, `macos27-arm64`, `linux-kvm-x64`, and `linux-tcg-rr` profiles (`BuiltinVmProfiles`, `FindVmProfile`, `RenderProfilesJson`, `ValidateProfileHost`) with acceleration (`Kvm`/`Hvf`/`Tcg`/`TcgIcount`) and disk-headroom checks.
- **End-to-End Offline `MockHypervisorBackend`**: Executes synthetic ELF64 guest payloads directly from mapped guest RAM to exercise VirtIO MMIO discovery, VirtIO-Blk persistence on `fs-bare`, VirtIO-Net frame exchange on `net-bare`, VirtIO-Console serial output, VirtIO-Rng entropy, and clean `Hlt`/`Shutdown` exits with zero host hypervisor privileges required.

## Usage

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

## Benchmarks

Measured with `lin bench --opt speed --samples 5 --time 200ms .` on `aarch64-macos` (`lin 0.22.0-rc.1`, pure Lin, `0 unsafe`, `0` FFI):

| Benchmark | `0.1.0` Median | `0.1.1` Median | Speedup | Throughput | B/op | allocs/op |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| `BenchVmmGuestMemRw4K` | `6.4 us` (`1.19 GB/s`) | `2.4 us` | **2.67×** | `3.20 GB/s` | `0 B` | `0` |
| `BenchVmmVirtioBlkRead512` | `46.5 us` (`4.8 KB`, `6 allocs`) | `2.7 us` | **17.2×** | `183.6 MB/s` | `0 B` | `0` |
| `BenchVmmElf64Load` | `3.8 us` (`1020.5 MB/s`) | `944.3 ns` | **4.02×** | `4.04 GB/s` | `0 B` | `0` |
| `BenchVmmVirtioNetTx64` | — | `656.1 ns` | — | `93.0 MB/s` | `0 B` | `0` |

## Cross-Target Verification

Passes `lin check --deny-warnings --include-tests` (`0` warnings) across all 6 targets, plus `lin test --no-cache` and `lin test --no-cache --race`:
- `native`
- `--target x86_64-linux`
- `--target aarch64-linux`
- `--target x86_64-windows`
- `--target wasm32-wasi`
- `--target js-none`

## License

Licensed under the Apache License, Version 2.0. See [LICENSE](LICENSE).
