"""Structured rulebook configuration loader for SpendWise AI chatbot."""

from __future__ import annotations

from dataclasses import dataclass, field
import json
from pathlib import Path
from typing import Any, Dict, List, Optional

from app.config import Settings


class RulebookUnavailableError(RuntimeError):
    """Raised when the versioned SpendWise rulebook PDF or config cannot be loaded safely."""


@dataclass(frozen=True)
class RuleDefinition:
    rule_id: str
    name: str
    situation: str
    action_label: str
    default_decision: str
    required_information: List[str] = field(default_factory=list)
    required_action: str = ""
    safety_restrictions: List[str] = field(default_factory=list)
    missing_data_behavior: str = ""
    fallback_behavior: str = ""


@dataclass(frozen=True)
class RulebookConfig:
    version: str
    title: str
    pdf_filename: str
    priority_order: List[str]
    decision_outcomes: Dict[str, Dict[str, str]]
    defaults: Dict[str, Any]
    trusted_sources: List[Dict[str, str]]
    proactive_opportunities: List[Dict[str, str]]
    rules: Dict[str, RuleDefinition]


def load_rulebook_config(settings: Optional[Settings] = None) -> RulebookConfig:
    """Validate PDF rulebook presence and load the structured rulebook JSON configuration."""
    cfg_settings = settings or Settings()
    pdf_path = Path(cfg_settings.rulebook_pdf_path)
    json_path = Path(cfg_settings.rulebook_config_path)

    if not pdf_path.is_file() or pdf_path.stat().st_size == 0:
        raise RulebookUnavailableError(
            f"Rulebook PDF is missing or unreadable at configured path: {pdf_path.name}"
        )
    if not json_path.is_file() or json_path.stat().st_size == 0:
        raise RulebookUnavailableError(
            f"Structured rulebook configuration is missing at configured path: {json_path.name}"
        )

    try:
        raw = json.loads(json_path.read_text(encoding="utf-8"))
    except Exception as exc:
        raise RulebookUnavailableError(f"Failed to parse rulebook configuration JSON: {exc}") from exc

    rules_map: Dict[str, RuleDefinition] = {}
    for entry in raw.get("rules", []):
        rule_id = str(entry["rule_id"])
        rules_map[rule_id] = RuleDefinition(
            rule_id=rule_id,
            name=str(entry.get("name", "")),
            situation=str(entry.get("situation", "")),
            action_label=str(entry.get("action_label", "GUIDE")),
            default_decision=str(entry.get("default_decision", "A")),
            required_information=list(entry.get("required_information", [])),
            required_action=str(entry.get("required_action", "")),
            safety_restrictions=list(entry.get("safety_restrictions", [])),
            missing_data_behavior=str(entry.get("missing_data_behavior", "")),
            fallback_behavior=str(entry.get("fallback_behavior", "")),
        )

    expected_ids = [f"R{idx:02d}" for idx in range(1, 16)]
    missing_ids = [rid for rid in expected_ids if rid not in rules_map]
    if missing_ids:
        raise RulebookUnavailableError(
            f"Rulebook configuration is incomplete; missing rules: {', '.join(missing_ids)}"
        )

    return RulebookConfig(
        version=str(raw.get("version", cfg_settings.rulebook_version)),
        title=str(raw.get("title", "SpendWise AI Financial Chatbot Rulebook")),
        pdf_filename=str(raw.get("pdf_filename", pdf_path.name)),
        priority_order=list(raw.get("priority_order", [])),
        decision_outcomes=dict(raw.get("decision_outcomes", {})),
        defaults=dict(raw.get("defaults", {})),
        trusted_sources=list(raw.get("trusted_sources", [])),
        proactive_opportunities=list(raw.get("proactive_opportunities", [])),
        rules=rules_map,
    )
