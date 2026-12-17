"""FinGPT multi-task financial language understanding adapter (PEFT LoRA over Llama-2-7B-Chat)."""

from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, Optional

from app.ai_models.base_model import BaseAIModel, detect_hardware_profile
from app.ai_models.schemas import FinGPTResult, FinGPTTask


TASK_INSTRUCTIONS: Dict[str, str] = {
    "sentiment": (
        "What is the sentiment of this financial text? Please choose an answer from {negative/neutral/positive}."
    ),
    "headline_classification": (
        "Classify the financial impact of this headline or update (e.g., positive/negative/neutral/actionable) "
        "and explain briefly."
    ),
    "information_extraction": (
        "Extract key financial entities, amounts, obligations, dates, and monetary relationships from the text."
    ),
    "financial_understanding": (
        "Explain the key financial meaning, obligations, and risks in this text in clear plain language."
    ),
    "financial_analysis": (
        "Analyze the financial implications, potential risks, and relevant household considerations in this text."
    ),
}


def build_fingpt_prompt(task: FinGPTTask, text: str) -> str:
    """Format prompt using the official FinGPT-MT Instruction/Input/Answer template."""
    instruction = TASK_INSTRUCTIONS.get(task, TASK_INSTRUCTIONS["financial_understanding"])
    return f"Instruction: {instruction}\nInput: {text.strip()}\nAnswer: "


class FinGPTModel(BaseAIModel):
    """Adapter for FinGPT/fingpt-mt_llama2-7b_lora (LoRA weights on meta-llama/Llama-2-7b-chat-hf)."""

    model_name = "fingpt"
    task_type = "financial_language_understanding"
    license_name = "MIT (FinGPT LoRA adapter) + Meta Llama 2 Community License (gated base model)"
    min_ram_gb = 14.0

    def __init__(
        self,
        model_id: str = "FinGPT/fingpt-mt_llama2-7b_lora",
        base_model_id: str = "meta-llama/Llama-2-7b-chat-hf",
        hf_token: str = "",
        enable_local_load: bool = False,
        cache_dir: Path | None = None,
    ):
        super().__init__(cache_dir=cache_dir)
        self.model_id = model_id
        self.base_model_id = base_model_id
        self.hf_token = hf_token.strip()
        self.enable_local_load = enable_local_load
        self._tokenizer: Any = None
        self._model: Any = None

    def check_requirements(self) -> Dict[str, Any]:
        hw = detect_hardware_profile()
        try:
            import peft  # noqa: F401
            import torch  # noqa: F401
            import transformers  # noqa: F401
        except ImportError as exc:
            return {
                "can_run": False,
                "recommended_device": hw["device"],
                "reason": f"Missing required package for FinGPT: {exc}",
            }

        cuda_ok = bool(hw["cuda_available"] and (hw.get("gpu_vram_gb") or 0.0) >= 6.0)
        avail_ram = hw.get("available_ram_gb") or 0.0
        total_ram = hw.get("total_ram_gb") or 0.0

        if not cuda_ok:
            if avail_ram < 14.0:
                return {
                    "can_run": False,
                    "recommended_device": "cpu",
                    "reason": (
                        f"FinGPT ({self.model_id} on {self.base_model_id}) requires either a CUDA GPU with >= 6 GB VRAM "
                        f"or >= 14 GB available system RAM for CPU FP16 inference. Detected: CUDA={hw['cuda_available']}, "
                        f"Total RAM={total_ram} GB, Available RAM={avail_ram} GB."
                    ),
                }

        if not self.enable_local_load:
            return {
                "can_run": False,
                "recommended_device": hw["device"],
                "reason": (
                    "FinGPT local 7B inference is disabled by default (set ENABLE_FINGPT_LOCAL=true and supply a valid "
                    "HF_TOKEN with Meta Llama-2 access to enable)."
                ),
            }

        if not self.hf_token:
            return {
                "can_run": False,
                "recommended_device": hw["device"],
                "reason": (
                    f"Base model '{self.base_model_id}' is gated on Hugging Face and requires HF_TOKEN with approved "
                    "Llama 2 license access."
                ),
            }

        return {
            "can_run": True,
            "recommended_device": hw["device"],
            "reason": None,
        }

    def _load_model_impl(self) -> None:
        import torch
        from peft import PeftModel
        from transformers import AutoModelForCausalLM, AutoTokenizer

        hw = detect_hardware_profile()
        self._device = hw["device"]
        cache = str(self.cache_dir)
        dtype = torch.float16 if hw["cuda_available"] else torch.float32

        self._tokenizer = AutoTokenizer.from_pretrained(
            self.base_model_id,
            token=self.hf_token,
            cache_dir=cache,
        )
        base_model = AutoModelForCausalLM.from_pretrained(
            self.base_model_id,
            token=self.hf_token,
            torch_dtype=dtype,
            device_map="auto" if hw["cuda_available"] else None,
            cache_dir=cache,
        )
        self._model = PeftModel.from_pretrained(
            base_model,
            self.model_id,
            cache_dir=cache,
        )
        if not hw["cuda_available"]:
            self._model.to("cpu")
        self._model.eval()
        self._torch = torch

    def analyze(self, text: str, task: FinGPTTask = "financial_understanding", max_new_tokens: int = 192) -> FinGPTResult:
        """Run FinGPT-MT financial NLP inference; never fakes output when unavailable."""
        clean = text.strip()
        if not clean:
            raise ValueError("Input text must not be empty.")

        try:
            self.ensure_loaded()
        except Exception as exc:
            return FinGPTResult(
                status="model_unavailable",
                model_id=self.model_id,
                base_model_id=self.base_model_id,
                task=task,
                hardware_or_access_limitation=str(exc),
            )

        prompt = build_fingpt_prompt(task, clean)
        inputs = self._tokenizer(prompt, return_tensors="pt", truncation=True, max_length=1024)
        inputs = {k: v.to(self._device) for k, v in inputs.items()}

        with self._torch.no_grad():
            output_ids = self._model.generate(
                **inputs,
                max_new_tokens=max_new_tokens,
                do_sample=False,
                pad_token_id=self._tokenizer.eos_token_id,
            )

        decoded = self._tokenizer.decode(output_ids[0], skip_special_tokens=True)
        answer = decoded.split("Answer:", 1)[-1].strip() if "Answer:" in decoded else decoded.strip()

        return FinGPTResult(
            status="ok",
            model_id=self.model_id,
            base_model_id=self.base_model_id,
            task=task,
            raw_output=answer,
            structured_findings={"task": task, "prompt_template": "Instruction-Input-Answer"},
        )
