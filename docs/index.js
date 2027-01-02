(() => {
  "use strict";

  const THEME_KEY = "lin-doc-theme";
  const root = document.documentElement;
  const isZh = root.dataset.defaultLang === "zh" || root.lang.toLowerCase().startsWith("zh");

  // Theme toggle
  const themeBtn = document.getElementById("themeBtn");
  if (themeBtn) {
    themeBtn.addEventListener("click", () => {
      const next = root.dataset.theme === "dark" ? "light" : "dark";
      root.dataset.theme = next;
      try { localStorage.setItem(THEME_KEY, next); } catch {}
    });
  }

  // Mobile nav toggle
  const menuBtn = document.getElementById("menuBtn");
  const mainNav = document.getElementById("mainNav");
  if (menuBtn && mainNav) {
    menuBtn.addEventListener("click", () => {
      const open = !mainNav.classList.contains("open");
      mainNav.classList.toggle("open", open);
      menuBtn.setAttribute("aria-expanded", open ? "true" : "false");
    });
    mainNav.querySelectorAll("a").forEach((link) => {
      link.addEventListener("click", () => {
        mainNav.classList.remove("open");
        menuBtn.setAttribute("aria-expanded", "false");
      });
    });
  }

  // Copy helpers
  async function copyText(text, btn) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    if (btn) {
      const label = btn.querySelector("[data-copy-label]");
      const orig = label ? label.textContent : null;
      if (label) {
        label.textContent = isZh ? "已复制" : "Copied";
        setTimeout(() => { label.textContent = orig; }, 1400);
      }
    }
  }

  document.querySelectorAll("[data-copy]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const text = btn.getAttribute("data-copy") || "";
      if (text) copyText(text, btn);
    });
  });

  // Domain Interactive Proof Block: MicroVM Guest Memory, VirtIO MMIO v2 & Backend DIP Explorer
  const mmioMapEl = document.getElementById("vmmMmioMap");
  const badgesEl = document.getElementById("vmmDipBadges");
  const codeOut = document.getElementById("vmmCodeOut");
  const copyCodeBtn = document.getElementById("copyVmmCode");

  if (mmioMapEl && badgesEl && codeOut) {
    const state = {
      boot: "elf64",
      vcpu: 2,
      mem: "strict16k",
      backend: "mock"
    };

    const devChecks = {
      console: document.getElementById("devConsole"),
      blk: document.getElementById("devBlk"),
      net: document.getElementById("devNet"),
      rng: document.getElementById("devRng")
    };

    const memProfiles = {
      standard: {
        policy: ".Standard",
        backing: ".HeapManaged",
        pageBytes: "4096u64",
        guard: "0u32",
        sizeBytes: "256u64 * 1024u64",
        endHex: "0x1003_FFFF",
        labelEn: "GuestMemory.Contiguous · 4 KiB dirty-page bitmap",
        labelZh: "GuestMemory.Contiguous · 4 KiB 脏页位图"
      },
      strict4k: {
        policy: ".StrictPageAligned",
        backing: ".AnonymousMmap",
        pageBytes: "4096u64",
        guard: "1u32",
        sizeBytes: "65536u64",
        endHex: "0x1000_FFFF",
        labelEn: "Non-GC AnonymousMmap · 4 KiB + 1 guard page/side",
        labelZh: "非 GC AnonymousMmap · 4 KiB 页 + 双侧 1 保护页"
      },
      strict16k: {
        policy: ".StrictPageAligned",
        backing: ".AnonymousMmap",
        pageBytes: "16384u64",
        guard: "2u32",
        sizeBytes: "65536u64",
        endHex: "0x1000_FFFF",
        labelEn: "Non-GC AnonymousMmap · 16 KiB Apple Silicon + 2 guards",
        labelZh: "非 GC AnonymousMmap · 16 KiB Apple Silicon + 双侧 2 保护页"
      },
      memfd2m: {
        policy: ".StrictPageAligned",
        backing: ".SharedMemfd",
        pageBytes: "2097152u64",
        guard: "1u32",
        sizeBytes: "4194304u64",
        endHex: "0x103F_FFFF",
        labelEn: "Non-GC SharedMemfd · 2 MiB hugepages + vhost-user fd",
        labelZh: "非 GC SharedMemfd · 2 MiB 大页 + 跨进程 fd"
      }
    };

    const backendMeta = {
      mock: {
        arch: ".Aarch64",
        profile: "offline-mock",
        typeName: "vmm.MockHypervisorBackend",
        ctor: "var hyp = vmm.MockHypervisorBackend.New()",
        boundaryEn: "0 unsafe · 0 FFI · Offline MockHypervisorBackend",
        boundaryZh: "0 unsafe · 0 FFI · 离线 MockHypervisorBackend"
      },
      kvm: {
        arch: ".X86_64",
        profile: "linux-kvm-x64",
        typeName: "kvm.KvmHypervisorBackend",
        ctor: "var hyp = try kvm.KvmHypervisorBackend.Open(\"/dev/kvm\")",
        boundaryEn: "DIP -> lin-community/kvm (/dev/kvm ioctl FFI isolated)",
        boundaryZh: "DIP -> lin-community/kvm（/dev/kvm ioctl FFI 隔离）"
      },
      hvf: {
        arch: ".Aarch64",
        profile: "macos27-arm64",
        typeName: "hvf.HvfHypervisorBackend",
        ctor: "var hyp = try hvf.HvfHypervisorBackend.New()",
        boundaryEn: "DIP -> lin-community/hvf (Hypervisor.framework FFI isolated)",
        boundaryZh: "DIP -> lin-community/hvf（Hypervisor.framework FFI 隔离）"
      }
    };

    function bindGroup(attr, key, parseIntVal) {
      const btns = document.querySelectorAll("[" + attr + "]");
      btns.forEach((btn) => {
        btn.addEventListener("click", () => {
          const raw = btn.getAttribute(attr);
          state[key] = parseIntVal ? parseInt(raw, 10) : raw;
          btns.forEach((b) => b.classList.toggle("active", b === btn));
          render();
        });
      });
    }

    bindGroup("data-boot", "boot", false);
    bindGroup("data-vcpu", "vcpu", true);
    bindGroup("data-mem", "mem", false);
    bindGroup("data-backend", "backend", false);

    Object.values(devChecks).forEach((cb) => {
      if (cb) cb.addEventListener("change", render);
    });

    function addRow(addr, name, tag, cls) {
      const row = document.createElement("div");
      row.className = "mmio-row" + (cls ? " " + cls : "");
      const a = document.createElement("span");
      a.className = "mmio-addr";
      a.textContent = addr;
      const n = document.createElement("span");
      n.className = "mmio-name";
      n.textContent = name;
      const t = document.createElement("span");
      t.className = "mmio-irq";
      t.textContent = tag;
      row.appendChild(a);
      row.appendChild(n);
      row.appendChild(t);
      mmioMapEl.appendChild(row);
    }

    function addBadge(text, cls) {
      const b = document.createElement("span");
      b.className = "posture-badge" + (cls ? " " + cls : "");
      b.textContent = text;
      badgesEl.appendChild(b);
    }

    function render() {
      const devs = {
        console: !!(devChecks.console && devChecks.console.checked),
        blk: !!(devChecks.blk && devChecks.blk.checked),
        net: !!(devChecks.net && devChecks.net.checked),
        rng: !!(devChecks.rng && devChecks.rng.checked)
      };
      const mp = memProfiles[state.mem] || memProfiles.strict16k;
      const bm = backendMeta[state.backend] || backendMeta.mock;

      mmioMapEl.innerHTML = "";
      addRow(
        "0x0A00_0000..0FFF",
        "VirtioConsole (ID 3 · MMIO v2)",
        devs.console ? "IRQ 1 · ON" : (isZh ? "总线就绪 · 未选中" : "Bus Slot · Idle"),
        devs.console ? "" : "off"
      );
      addRow(
        "0x0A00_1000..1FFF",
        "VirtioBlk[D] (ID 2 · fs_bare.BlockDevice)",
        devs.blk ? "IRQ 2 · ON" : (isZh ? "总线就绪 · 未选中" : "Bus Slot · Idle"),
        devs.blk ? "" : "off"
      );
      addRow(
        "0x0A00_2000..2FFF",
        "VirtioNet[N] (ID 1 · net_bare.NetDevice)",
        devs.net ? "IRQ 3 · ON" : (isZh ? "总线就绪 · 未选中" : "Bus Slot · Idle"),
        devs.net ? "" : "off"
      );
      addRow(
        "0x0A00_3000..3FFF",
        "VirtioRng (ID 4 · Split Virtqueue)",
        devs.rng ? "IRQ 4 · ON" : (isZh ? "总线就绪 · 未选中" : "Bus Slot · Idle"),
        devs.rng ? "" : "off"
      );
      addRow(
        "0x1000_0000.." + mp.endHex.slice(2),
        isZh ? mp.labelZh : mp.labelEn,
        "SMP " + state.vcpu + " vCPU",
        "ram"
      );

      badgesEl.innerHTML = "";
      addBadge(isZh ? bm.boundaryZh : bm.boundaryEn, state.backend === "mock" ? "" : "info");
      addBadge(
        state.vcpu > 1
          ? (isZh ? "SmpHypervisorBackend · 轮转调度 + IPI" : "SmpHypervisorBackend · Round-Robin + IPI")
          : (isZh ? "单 vCPU · HypervisorBackend 契约" : "1 vCPU · Frozen HypervisorBackend"),
        "info"
      );
      addBadge("GuestMem 4K: 2.4 us (3.20 GB/s · 0 allocs)", "");
      if (state.boot === "elf64") addBadge("ELF64 Load: 944.3 ns (4.04 GB/s · 0 allocs)", "");
      if (state.boot === "macho") addBadge(isZh ? "Mach-O 32/64/Fat 头解析 + LC_CODE_SIGNATURE" : "Mach-O 32/64/Fat Inspector + LC_CODE_SIGNATURE", "warn");
      if (devs.blk) addBadge("VirtioBlk 512B: 2.7 us (183.6 MB/s · 0 allocs)", "");
      if (devs.net) addBadge("VirtioNet TX64: 656.1 ns (93.0 MB/s · 0 allocs)", "");

      const lines = [
        "import fs_bare",
        "import net_bare",
        "import vmm",
        "import vmm.machine"
      ];
      if (state.backend === "kvm") lines.push("import kvm // FFI backend implementing vmm.backend.HypervisorBackend");
      if (state.backend === "hvf") lines.push("import hvf // FFI backend implementing vmm.backend.HypervisorBackend");

      lines.push("");
      lines.push("fun LaunchMicroVm(disk: fs_bare.MemoryBlockDevice, nic: net_bare.LoopbackNetDevice, img: Slice[U8]) -> Unit ! vmm.VmmError {");

      if (state.mem !== "standard") {
        lines.push("\t// 1. Non-GC mmap isolation contract (vmm 0.3.0)");
        lines.push("\tvar alloc = vmm.MockMmapAllocator.New(0x2_0000_0000u64)");
        lines.push("\tvar reg = vmm.IsolatedMemRegistry.New(" + mp.policy + ")");
        lines.push("\t_ = try reg.AllocateAndRegister(var alloc, 0u32, vmm.DEFAULT_RAM_BASE, " + mp.sizeBytes + ", " + mp.pageBytes + ", " + mp.backing + ", " + mp.guard + ", vmm.MemoryRegionFlags.ReadWriteExec())");
        lines.push("");
      }

      if (state.backend !== "mock") {
        lines.push("\t// Validate declarative host profile before hardware backend init");
        lines.push("\tmatch vmm.FindVmProfile(\"" + bm.profile + "\") { .Some(_) => {} .None => {} }");
      }

      lines.push("\t// 2. Construct MicroVm over frozen HypervisorBackend DIP");
      lines.push("\t" + bm.ctor);
      if (state.vcpu > 1) {
        lines.push("\tlet topo = vmm.VcpuTopology.Symmetric(" + state.vcpu + "u32)");
        lines.push("\ttry topo.Validate(16i32)");
      }
      lines.push("\tlet cfg = vmm.VmConfig{ arch: " + bm.arch + "; vcpuCount: " + state.vcpu + "i32; memoryBytes: " + mp.sizeBytes + "; enableIrqChip: true }");
      lines.push("\tvar vm = try machine.MicroVm[" + bm.typeName + ", fs_bare.MemoryBlockDevice, net_bare.LoopbackNetDevice].New(var hyp, cfg, vmm.DEFAULT_RAM_BASE, disk, nic, 42u64)");

      if (state.boot === "elf64") {
        lines.push("\t_ = try vm.LoadElf64Kernel(img) // ELF64 PT_LOAD + BSS zero-fill");
      } else if (state.boot === "raw") {
        lines.push("\t_ = try vm.LoadRawKernel(img, vmm.DEFAULT_RAM_BASE)");
      } else {
        lines.push("\tlet macho = try vmm.ParseMachoHeader(img) // Inspect Mach-O 32/64/Fat + LC_CODE_SIGNATURE");
        lines.push("\t_ = macho.hasCodeSignature");
      }

      if (state.vcpu > 1) {
        const cpuList = Array.from({ length: state.vcpu }, (_, idx) => idx + "u32").join(", ");
        lines.push("\tlet cpus: List[U32] = [" + cpuList + "]");
        lines.push("\t_ = try machine.RunSmpRoundRobin(var vm, cpus, 16u64, 64u64)");
      } else {
        lines.push("\t_ = try vm.RunVcpu(0u32, 256u64)");
      }

      if (state.mem !== "standard") {
        lines.push("\t_ = try reg.ReleaseAll(var alloc)");
      }
      lines.push("\ttry vm.Destroy()");
      lines.push("\t.Ok(.())");
      lines.push("}");

      const codeText = lines.join("\n");
      codeOut.textContent = codeText;
      if (copyCodeBtn) copyCodeBtn.setAttribute("data-copy", codeText);
    }

    render();
  }
})();
