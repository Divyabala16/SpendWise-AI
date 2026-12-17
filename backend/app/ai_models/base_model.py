"""Base model abstraction, hardware diagnostics, and lazy-loading primitives."""

from __future__ import annotations

import ctypes
import os
import struct
import threading
from abc import ABC, abstractmethod
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Optional


def get_system_memory_gb() -> Dict[str, Optional[float]]:
    """Return total and currently available physical RAM in GB (cross-platform)."""
    if os.name == "nt":
        try:
            buf = ctypes.create_string_buffer(64)
            struct.pack_into("I", buf, 0, 64)
            if ctypes.windll.kernel32.GlobalMemoryStatusEx(buf):
                vals = struct.unpack_from("IIQQQQQQQ", buf, 0)
                return {
                    "total_ram_gb": round(vals[2] / 1e9, 2),
                    "available_ram_gb": round(vals[3] / 1e9, 2),
                }
        except Exception:
            pass
    else:
        try:
            meminfo: Dict[str, int] = {}
            with open("/proc/meminfo", encoding="utf-8") as fh:
                for line in fh:
                    key, val = line.split(":", 1)
                    meminfo[key.strip()] = int(val.strip().split()[0])
            return {
                "total_ram_gb": round(meminfo["MemTotal"] / 1e6, 2),
                "available_ram_gb": round(meminfo.get("MemAvailable", meminfo["MemFree"]) / 1e6, 2),
            }
        except Exception:
            pass
    return {"total_ram_gb": None, "available_ram_gb": None}


def detect_hardware_profile() -> Dict[str, Any]:
    """Inspect CPU, RAM, and optional CUDA GPU availability without raising."""
    cuda_available = False
    gpu_name: Optional[str] = None
    gpu_vram_gb: Optional[float] = None
    torch_version: Optional[str] = None

    try:
        import torch

        torch_version = getattr(torch, "__version__", None)
        cuda_available = bool(torch.cuda.is_available())
        if cuda_available:
            gpu_name = torch.cuda.get_device_name(0)
            props = torch.cuda.get_device_properties(0)
            gpu_vram_gb = round(props.total_memory / 1e9, 2)
    except Exception:
        pass

    mem = get_system_memory_gb()
    return {
        "cpu_cores": os.cpu_count(),
        "cuda_available": cuda_available,
        "gpu_name": gpu_name,
        "gpu_vram_gb": gpu_vram_gb,
        "torch_version": torch_version,
        "device": "cuda" if cuda_available else "cpu",
        **mem,
    }


def resolve_cache_dir(configured_dir: str = "") -> Path:
    """Resolve Hugging Face model cache directory (defaults to backend/.model_cache on D:)."""
    if configured_dir and configured_dir.strip():
        target = Path(configured_dir.strip())
    else:
        target = Path(__file__).resolve().parents[2] / ".model_cache"
    target.mkdir(parents=True, exist_ok=True)
    return target


class BaseAIModel(ABC):
    """Thread-safe lazy-loading base class for pretrained AI model adapters."""

    model_name: str
    model_id: str
    task_type: str
    license_name: str
    min_ram_gb: float = 0.5

    def __init__(self, cache_dir: Optional[Path] = None):
        self.cache_dir = cache_dir or resolve_cache_dir()
        self._lock = threading.Lock()
        self._loaded = False
        self._load_error: Optional[str] = None
        self._device: str = "cpu"
        self._last_loaded_at: Optional[datetime] = None

    @abstractmethod
    def check_requirements(self) -> Dict[str, Any]:
        """Check package, token, and hardware feasibility without loading weights."""

    @abstractmethod
    def _load_model_impl(self) -> None:
        """Load pretrained tokenizer/model/pipeline into memory."""

    def ensure_loaded(self) -> None:
        """Lazy-load the model once in a thread-safe manner."""
        if self._loaded:
            return
        with self._lock:
            if self._loaded:
                return
            reqs = self.check_requirements()
            if not reqs.get("can_run", False):
                reason = reqs.get("reason") or "Model requirements not met."
                self._load_error = reason
                raise RuntimeError(reason)
            try:
                self._load_model_impl()
                self._loaded = True
                self._load_error = None
                self._last_loaded_at = datetime.now(timezone.utc)
            except Exception as exc:
                self._load_error = str(exc)
                raise

    def get_status(self) -> Dict[str, Any]:
        reqs = self.check_requirements()
        return {
            "name": self.model_name,
            "model_id": self.model_id,
            "task_type": self.task_type,
            "license": self.license_name,
            "loaded": self._loaded,
            "available": bool(reqs.get("can_run", False)),
            "device": self._device if self._loaded else reqs.get("recommended_device", "cpu"),
            "status": "loaded" if self._loaded else ("ready_lazy" if reqs.get("can_run") else "unavailable"),
            "reason": self._load_error or reqs.get("reason"),
            "last_loaded_at": self._last_loaded_at.isoformat() if self._last_loaded_at else None,
        }

    def unload(self) -> None:
        """Release model weights from memory."""
        with self._lock:
            self._loaded = False
            self._last_loaded_at = None
