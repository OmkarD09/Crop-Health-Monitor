"""Phase 6 grounded assistant evaluation: Nemotron, Qwen & EN/MR/HI template fallback (M02)."""
from __future__ import annotations

import re
import time
from typing import Any, Literal
from uuid import UUID

import httpx
from psycopg.types.json import Jsonb

from app.database import Settings

LanguageCode = Literal["en", "mr", "hi"]

FORBIDDEN_CLAIMS = (
    "confirmed disease",
    "definitely disease",
    "guaranteed yield",
    "apply fungicide",
    "spray pesticide",
    "chemical treatment",
)

UNCERTAINTY_CUES = {
    "en": ("check", "uncertain", "cannot confirm", "single", "verify", "person", "insufficient", "clear"),
    "mr": ("तपासा", "अनिश्चित", "खात्री", "पाहणी", "प्रत्यक्ष", "पुरेशी", "स्वच्छ"),
    "hi": ("जांच", "जाँच", "अनिश्चित", "पुष्टि", "प्रत्यक्ष", "व्यक्तिगत", "पर्याप्त", "साफ", "देखें"),
}


def build_grounded_facts(conn, analysis_id: UUID) -> dict[str, Any]:
    """Assemble strictly verified measurements and dates for an analysis (never invented)."""
    row = conn.execute(
        """
        SELECT a.id, a.farm_id, f.name AS farm_name, a.boundary_version, a.state,
               a.coverage_fraction, a.valid_area_m2, a.unknown_area_m2, a.field_area_m2,
               a.ndvi_min, a.ndvi_max, a.ndvi_median, a.comparison_summary, a.summary,
               (SELECT s.crop FROM seasons s WHERE s.id = a.season_id) AS crop,
               (SELECT o.acquired_at FROM analysis_observations ao
                JOIN observations o ON o.id = ao.observation_id
                WHERE ao.analysis_id = a.id AND o.product = 'sentinel-2-l2a'
                ORDER BY o.acquired_at DESC LIMIT 1) AS latest_obs_at
        FROM analyses a
        JOIN farms f ON f.id = a.farm_id
        WHERE a.id = %s
        """,
        (analysis_id,),
    ).fetchone()
    if not row:
        raise ValueError("Analysis not found.")

    zones = conn.execute(
        """
        SELECT zone_class, is_overlay, area_m2, evidence
        FROM zones
        WHERE analysis_id = %s
        ORDER BY is_overlay ASC,
                 CASE zone_class
                     WHEN 'check_first' THEN 1
                     WHEN 'moderate_decline' THEN 2
                     WHEN 'watch' THEN 3
                     WHEN 'stable' THEN 4
                     ELSE 5
                 END,
                 area_m2 DESC
        """,
        (analysis_id,),
    ).fetchall()

    comp = row.get("comparison_summary") or {}
    latest_date = (comp.get("latest_date") or (row["latest_obs_at"].isoformat() if row.get("latest_obs_at") else None))
    baseline_date = comp.get("baseline_date")
    latest_str = latest_date[:10] if latest_date else None
    baseline_str = baseline_date[:10] if baseline_date else None

    top_zone = next((z for z in zones if not z["is_overlay"] and z["zone_class"] != "stable"), None)
    if top_zone is None and zones:
        top_zone = zones[0]

    top_patch = None
    if top_zone:
        ev = top_zone.get("evidence") or {}
        top_patch = {
            "zone_class": top_zone["zone_class"],
            "patch_number": ev.get("patch_number"),
            "area_acres": round(float(top_zone["area_m2"]) / 4046.8564224, 2),
            "delta_ndvi": ev.get("delta_ndvi_mean"),
            "reason": ev.get("reason"),
            "next_step": ev.get("next_step"),
        }

    return {
        "analysis_id": str(row["id"]),
        "farm_name": row["farm_name"],
        "crop": row.get("crop") or "crop",
        "boundary_version": int(row["boundary_version"]),
        "state": row["state"],
        "latest_date": latest_str,
        "baseline_date": baseline_str,
        "coverage_pct": round(float(row["coverage_fraction"]) * 100),
        "field_area_acres": round(float(row["field_area_m2"]) / 4046.8564224, 2),
        "ndvi_median": round(float(row["ndvi_median"]), 2) if row.get("ndvi_median") is not None else None,
        "confidence": comp.get("confidence") or ("insufficient" if not baseline_str else "moderate"),
        "withheld_reasons": comp.get("reasons") or [],
        "top_patch": top_patch,
    }


def render_template_explanation(
    facts: dict[str, Any],
    lang: LanguageCode = "en",
    question: str | None = None,
) -> str:
    """Deterministic plain-language summary in EN, MR or HI using only verified measurements."""
    farm = facts["farm_name"]
    cov = facts["coverage_pct"]
    latest = facts["latest_date"] or "unavailable"
    baseline = facts["baseline_date"]
    patch = facts.get("top_patch")
    ndvi_med = facts.get("ndvi_median")
    confidence = facts.get("confidence", "insufficient")

    zone_names = {
        "en": {
            "check_first": "Check first patch",
            "moderate_decline": "Moderate decline area",
            "watch": "Watch area",
            "stable": "Stable area",
            "insufficient_data": "Unclear / insufficient data area",
        },
        "mr": {
            "check_first": "प्रथम तपासण्याचा भाग",
            "moderate_decline": "मध्यम घट झालेला भाग",
            "watch": "लक्ष ठेवण्याचा भाग",
            "stable": "स्थिर भाग",
            "insufficient_data": "अपुरी माहिती असलेला भाग",
        },
        "hi": {
            "check_first": "सबसे पहले जांचने का हिस्सा",
            "moderate_decline": "मध्यम कमी वाला हिस्सा",
            "watch": "निगरानी वाला हिस्सा",
            "stable": "स्थिर हिस्सा",
            "insufficient_data": "कम जानकारी वाला हिस्सा",
        },
    }
    conf_names = {
        "en": {"high": "high", "moderate": "moderate", "low": "low", "insufficient": "insufficient"},
        "mr": {"high": "जास्त", "moderate": "मध्यम", "low": "कमी", "insufficient": "अपुऱ्या पुराव्यावर आधारित"},
        "hi": {"high": "अधिक", "moderate": "मध्यम", "low": "कम", "insufficient": "अपर्याप्त प्रमाण"},
    }

    if lang == "mr":
        date_part = (
            f"{baseline} ते {latest} दरम्यान"
            if baseline and facts.get("latest_date")
            else f"{latest} च्या प्रतिमेनुसार"
        )
        z_label = zone_names["mr"].get(patch["zone_class"], "निवडलेला भाग") if patch else ""
        patch_num = f" #{patch['patch_number']}" if patch and patch.get("patch_number") else ""
        loc_part = (
            f"{z_label}{patch_num} ({patch['area_acres']:.2f} एकर)"
            if patch
            else f"{farm} शेत ({facts['field_area_acres']:.2f} एकर)"
        )
        val_part = (
            f"स्वच्छ क्षेत्र {cov}% असून सरासरी हिरवेपणा {ndvi_med:.2f} आहे."
            if ndvi_med is not None
            else f"स्वच्छ क्षेत्र {cov}% आहे."
        )
        if patch and patch.get("delta_ndvi") is not None:
            val_part += f" या भागात हिरवेपणातील बदल {patch['delta_ndvi']:+.2f} मोजला आहे."
        conf_mr = conf_names["mr"].get(confidence, confidence)
        uncertain = (
            " ही खात्रीशीर रोगनिदान चाचणी नाही; विश्वासार्हता: "
            f"{conf_mr}. कृपया प्रत्यक्ष शेतात जाऊन झाडांची, मातीची व पाण्याची तपासणी करा."
        )
        return f"{farm}: {date_part} {loc_part} तपासणे योग्य ठरेल. {val_part}{uncertain}"

    if lang == "hi":
        date_part = (
            f"{baseline} से {latest} की तुलना में"
            if baseline and facts.get("latest_date")
            else f"{latest} की छवि के अनुसार"
        )
        z_label = zone_names["hi"].get(patch["zone_class"], "चयनित क्षेत्र") if patch else ""
        patch_num = f" #{patch['patch_number']}" if patch and patch.get("patch_number") else ""
        loc_part = (
            f"{z_label}{patch_num} ({patch['area_acres']:.2f} एकड़)"
            if patch
            else f"{farm} खेत ({facts['field_area_acres']:.2f} एकड़)"
        )
        val_part = (
            f"साफ दृश्य भाग {cov}% और औसत हरियाली स्तर {ndvi_med:.2f} है।"
            if ndvi_med is not None
            else f"साफ दृश्य भाग {cov}% है।"
        )
        if patch and patch.get("delta_ndvi") is not None:
            val_part += f" इस हिस्से में हरियाली का बदलाव {patch['delta_ndvi']:+.2f} दर्ज हुआ है।"
        conf_hi = conf_names["hi"].get(confidence, confidence)
        uncertain = (
            " यह किसी रोग या कमी की पक्की पुष्टि नहीं है; भरोसा स्तर: "
            f"{conf_hi}। कृपया खेत में जाकर पौधों, मिट्टी और पानी की प्रत्यक्ष जांच करें।"
        )
        return f"{farm}: {date_part} {loc_part} की जांच पहले करें। {val_part}{uncertain}"

    # Default English — plain language without requiring technical index names.
    date_part = f"Comparing {baseline} to {latest}" if baseline and facts.get("latest_date") else f"Image date {latest}"
    if patch and patch["zone_class"] in {"check_first", "moderate_decline", "watch"}:
        patch_id = f" #{patch['patch_number']}" if patch.get("patch_number") else ""
        z_label = zone_names["en"].get(patch["zone_class"], patch["zone_class"].replace("_", " "))
        delta_txt = f" (greenness change {patch['delta_ndvi']:+.2f})" if patch.get("delta_ndvi") is not None else ""
        focus = (
            f"Start with {z_label}{patch_id} "
            f"covering {patch['area_acres']:.2f} acres{delta_txt}."
        )
    elif patch and patch["zone_class"] == "insufficient_data":
        focus = f"Coverage or comparison evidence is insufficient across {patch['area_acres']:.2f} acres."
    else:
        focus = f"Readings across {farm} ({facts['field_area_acres']:.2f} acres) appear steady."

    med_txt = f" Field average greenness is {ndvi_med:.2f}." if ndvi_med is not None else ""
    reasons = " ".join(facts.get("withheld_reasons") or [])
    extra = f" Note: {reasons}" if reasons else ""
    return (
        f"{farm} ({date_part}, {cov}% clear coverage): {focus}{med_txt} "
        f"Certainty is {confidence}; an unusual reading cannot confirm disease or nutrient deficiency—"
        f"please check plants, soil and water in person.{extra}"
    )


def _allowed_numbers(facts: dict[str, Any]) -> set[str]:
    allowed = {"5", "10"}  # harmless depth/plant inspection sample references
    for key in ("coverage_pct", "field_area_acres", "ndvi_median", "boundary_version"):
        val = facts.get(key)
        if val is not None:
            allowed.add(str(val))
            if isinstance(val, float):
                allowed.add(f"{val:.2f}")
                allowed.add(f"{val:.1f}")
    patch = facts.get("top_patch") or {}
    for key in ("area_acres", "delta_ndvi", "patch_number"):
        val = patch.get(key)
        if val is not None:
            allowed.add(str(val))
            allowed.add(str(abs(val)))
            if isinstance(val, float):
                allowed.add(f"{val:.2f}")
                allowed.add(f"{abs(val):.2f}")
                allowed.add(f"{val:+.2f}")
    for dkey in ("latest_date", "baseline_date"):
        dval = facts.get(dkey)
        if isinstance(dval, str):
            allowed.update(dval.split("-"))
    # Permit numbers that are part of the farm's own name (e.g. "Plot 6").
    allowed.update(re.findall(r"\d+", facts.get("farm_name") or ""))
    return allowed


def verify_grounded_response(
    text: str,
    facts: dict[str, Any],
    lang: LanguageCode = "en",
) -> dict[str, Any]:
    """Verify date, location, uncertainty and numeric grounding of an assistant reply."""
    lowered = text.lower()
    has_date = True
    if facts.get("latest_date"):
        has_date = facts["latest_date"] in text

    has_location = facts["farm_name"].lower() in lowered or any(
        w in lowered for w in ("patch", "field", "acre", "एकर", "एकड़", "शेत", "खेत", "भाग", "हिस्से", "हिस्सा", "पैच", "क्षेत्र")
    )
    has_uncertainty = any(cue in lowered for cue in UNCERTAINTY_CUES[lang]) or any(
        cue in lowered for cue in UNCERTAINTY_CUES["en"]
    )
    has_forbidden = any(phrase in lowered for phrase in FORBIDDEN_CLAIMS)

    allowed = _allowed_numbers(facts)
    # Remove ISO dates and farm name before scanning standalone numbers.
    text_no_dates = re.sub(r"\b\d{4}-\d{2}-\d{2}\b", " ", text)
    found_nums = re.findall(r"(?<![A-Za-z0-9_])[+-]?\d+(?:\.\d+)?", text_no_dates)
    ungrounded = [n for n in found_nums if n not in allowed and n.lstrip("+") not in allowed]

    grounded = bool(text.strip()) and has_date and has_location and has_uncertainty and not has_forbidden and not ungrounded
    return {
        "grounded": grounded,
        "has_date": has_date,
        "has_location": has_location,
        "has_uncertainty": has_uncertainty,
        "has_forbidden_claim": has_forbidden,
        "ungrounded_numbers": ungrounded,
    }


def _list_ollama_models(base_url: str, timeout_s: float) -> list[str]:
    """Return locally installed Ollama model tags without failing if Ollama is off."""
    try:
        with httpx.Client(timeout=min(2.0, timeout_s)) as http:
            resp = http.get(f"{base_url.rstrip('/')}/api/tags")
        if resp.status_code >= 400:
            return []
        models = resp.json().get("models") or []
        return [str(m["name"]) for m in models if isinstance(m, dict) and m.get("name")]
    except Exception:
        return []


def _query_ollama(
    *,
    base_url: str,
    model: str,
    prompt: str,
    timeout_s: float,
    client: httpx.Client | None = None,
) -> tuple[str | None, float, str | None]:
    t0 = time.perf_counter()
    own = client is None
    http = client or httpx.Client(timeout=timeout_s)
    try:
        resp = http.post(
            f"{base_url.rstrip('/')}/api/generate",
            json={
                "model": model,
                "prompt": prompt,
                "stream": False,
                "options": {"temperature": 0.1, "num_predict": 220},
            },
        )
        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        if resp.status_code >= 400:
            return None, elapsed_ms, f"http_{resp.status_code}"
        body = resp.json()
        text = (body.get("response") or "").strip()
        if not text:
            return None, elapsed_ms, "empty_response"
        return text, elapsed_ms, None
    except httpx.HTTPError:
        return None, round((time.perf_counter() - t0) * 1000.0, 2), "unreachable"
    except Exception:
        return None, round((time.perf_counter() - t0) * 1000.0, 2), "invalid_response"
    finally:
        if own:
            http.close()


def _query_openai_compatible(
    *,
    base_url: str,
    api_key: str,
    model: str,
    prompt: str,
    timeout_s: float,
    client: httpx.Client | None = None,
) -> tuple[str | None, float, str | None]:
    """Query an OpenAI-compatible chat endpoint (Groq, OpenRouter, Together, HF, etc.)."""
    t0 = time.perf_counter()
    own = client is None
    http = client or httpx.Client(timeout=timeout_s)
    try:
        payload: dict[str, Any] = {
            "model": model,
            "temperature": 0.1,
            "max_tokens": 300,
            "messages": [{"role": "user", "content": prompt}],
        }
        # OpenRouter reasoning-capable free models (e.g. Nemotron 3.5) spend all tokens on
        # hidden reasoning unless disabled, leaving message.content empty.
        if "openrouter.ai" in base_url.lower():
            payload["reasoning"] = {"enabled": False}
        resp = http.post(
            f"{base_url.rstrip('/')}/chat/completions",
            headers={"Authorization": f"Bearer {api_key}"},
            json=payload,
        )
        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        if resp.status_code >= 400:
            return None, elapsed_ms, f"http_{resp.status_code}"
        body = resp.json()
        choices = body.get("choices") or []
        text = ""
        if choices and isinstance(choices[0], dict):
            msg = choices[0].get("message") or {}
            text = (msg.get("content") or "").strip()
        if not text:
            return None, elapsed_ms, "empty_response"
        return text, elapsed_ms, None
    except httpx.HTTPError:
        return None, round((time.perf_counter() - t0) * 1000.0, 2), "unreachable"
    except Exception:
        return None, round((time.perf_counter() - t0) * 1000.0, 2), "invalid_response"
    finally:
        if own:
            http.close()


def compare_assistant_candidates(
    conn,
    analysis_id: UUID,
    *,
    lang: LanguageCode = "en",
    question: str | None = None,
    compare_candidates: bool = True,
    ollama_client: httpx.Client | None = None,
) -> dict[str, Any]:
    """Generate a grounded answer in EN/MR/HI and benchmark Nemotron, Qwen & template fallback."""
    settings = Settings()
    facts = build_grounded_facts(conn, analysis_id)

    t0 = time.perf_counter()
    template_text = render_template_explanation(facts, lang=lang, question=question)
    tpl_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    tpl_check = verify_grounded_response(template_text, facts, lang=lang)

    candidates: list[dict[str, Any]] = [
        {
            "candidate": "template_fallback",
            "model": "deterministic-template-v1",
            "language": lang,
            "status": "adopted" if tpl_check["grounded"] else "failed",
            "runtime_ms": tpl_ms,
            "grounding": tpl_check,
            "response": template_text,
            "decision": "adopted",
            "reason": "Zero-GPU deterministic summary built strictly from verified database measurements.",
        }
    ]

    adopted_answer = template_text
    source_used = "template_fallback"

    # Fast farmer path: when a cloud OpenAI-compatible key is configured and the caller does not
    # request the multi-model benchmark (compare_candidates=False), call cloud_llm directly first
    # so farmers get one fast answer (~1.5-2s) without waiting on unreachable local Ollama ports.
    has_cloud_key = (
        settings.llm_api_key is not None and bool(settings.llm_api_key.get_secret_value().strip())
    )
    if not compare_candidates and has_cloud_key:
        lang_name = {"en": "English", "mr": "Marathi", "hi": "Hindi"}[lang]
        req_date = f"'{facts['latest_date']}'" if facts.get("latest_date") else "the latest date"
        fast_prompt = (
            f"Write 2-3 plain, friendly sentences in {lang_name} answering the farmer's question using ONLY the verified Facts below.\n"
            "Strict grounding rules:\n"
            f"- REQUIRED: Include the exact farm name \"{facts['farm_name']}\" and exact most recent past observation date {req_date} verbatim (do NOT translate the farm name, omit the date, or refer to {req_date} as a future or next pass).\n"
            "- Do NOT invent or convert numbers (no hectares if only acres are given, no numbered bullet points 1/2/3).\n"
            "- Do NOT diagnose a confirmed disease or prescribe chemicals; state that an in-person check is needed to verify the cause.\n"
            f"Facts: {facts}\nQuestion: {question or 'Where should I walk first?'}"
        )
        reply, ms, err = _query_openai_compatible(
            base_url=settings.llm_base_url,
            api_key=settings.llm_api_key.get_secret_value().strip(),  # type: ignore[union-attr]
            model=settings.llm_model,
            prompt=fast_prompt,
            timeout_s=settings.assistant_timeout_s,
            client=ollama_client,
        )
        if not err and reply is not None:
            check = verify_grounded_response(reply, facts, lang=lang)
            if check["grounded"]:
                adopted_answer = reply
                source_used = "cloud_llm"
            candidates.append(
                {
                    "candidate": "cloud_llm",
                    "model": settings.llm_model,
                    "language": lang,
                    "status": "passed" if check["grounded"] else "ungrounded_rejected",
                    "runtime_ms": ms,
                    "grounding": check,
                    "response": reply if check["grounded"] else None,
                    "decision": "available_verified" if check["grounded"] else "deferred",
                    "reason": (
                        "Passed grounding checks (dates, location, uncertainty and exact numbers)."
                        if check["grounded"]
                        else f"Rejected for ungrounded output (ungrounded numbers={check['ungrounded_numbers']})."
                    ),
                }
            )
        else:
            candidates.append(
                {
                    "candidate": "cloud_llm",
                    "model": settings.llm_model,
                    "language": lang,
                    "status": "unavailable",
                    "runtime_ms": ms,
                    "grounding": None,
                    "response": None,
                    "decision": "deferred",
                    "reason": f"Cloud model unavailable ({err}); template fallback used.",
                }
            )

    if compare_candidates:
        lang_name = {"en": "English", "mr": "Marathi", "hi": "Hindi"}[lang]
        req_date = f"'{facts['latest_date']}'" if facts.get("latest_date") else "the latest date"
        prompt = (
            f"Write 2-3 plain sentences in {lang_name} answering the farmer's question using ONLY the verified Facts below.\n"
            "Strict grounding rules:\n"
            f"- REQUIRED: Include the exact farm name \"{facts['farm_name']}\" and exact most recent past observation date {req_date} verbatim (do NOT translate the farm name, omit the date, or refer to {req_date} as a future or next pass).\n"
            "- Do NOT invent or convert numbers (no hectares if only acres are given, no numbered bullet points 1/2/3).\n"
            "- Do NOT diagnose a confirmed disease or prescribe chemicals; state that an in-person check is needed to verify the cause.\n"
            f"Facts: {facts}\nQuestion: {question or 'Where should I walk first?'}"
        )

        # Build Ollama model checks: always benchmark configured Nemotron & Qwen slots,
        # plus any other installed local Ollama model (e.g. gemma4:e2b) during live runtime.
        ollama_targets: list[tuple[str, str]] = [
            ("nemotron", settings.nemotron_model),
            ("qwen", settings.qwen_model),
        ]
        if ollama_client is None:
            installed = _list_ollama_models(settings.ollama_base_url, settings.assistant_timeout_s)
            configured = {settings.nemotron_model, settings.qwen_model}
            extra = next((m for m in installed if m not in configured), None)
            if extra:
                ollama_targets.append(("ollama_local", extra))

        for cand_key, model_name in ollama_targets:
            reply, ms, err = _query_ollama(
                base_url=settings.ollama_base_url,
                model=model_name,
                prompt=prompt,
                timeout_s=settings.assistant_timeout_s,
                client=ollama_client,
            )
            if err or reply is None:
                candidates.append(
                    {
                        "candidate": cand_key,
                        "model": model_name,
                        "language": lang,
                        "status": "unavailable",
                        "runtime_ms": ms,
                        "grounding": None,
                        "response": None,
                        "decision": "deferred",
                        "reason": f"Local Ollama model '{model_name}' unavailable ({err}); template fallback used.",
                    }
                )
                continue

            check = verify_grounded_response(reply, facts, lang=lang)
            if check["grounded"]:
                status = "passed"
                decision = "available_verified"
                reason = "Passed grounding checks (dates, location, uncertainty and exact numbers)."
                if source_used == "template_fallback":
                    adopted_answer = reply
                    source_used = cand_key
            else:
                status = "ungrounded_rejected"
                decision = "deferred"
                reason = (
                    "Rejected for ungrounded output "
                    f"(ungrounded numbers={check['ungrounded_numbers']}, "
                    f"has_date={check['has_date']}, has_uncertainty={check['has_uncertainty']})."
                )

            candidates.append(
                {
                    "candidate": cand_key,
                    "model": model_name,
                    "language": lang,
                    "status": status,
                    "runtime_ms": ms,
                    "grounding": check,
                    "response": reply if check["grounded"] else None,
                    "decision": decision,
                    "reason": reason,
                }
            )

        if settings.llm_api_key is not None and settings.llm_api_key.get_secret_value().strip():
            reply, ms, err = _query_openai_compatible(
                base_url=settings.llm_base_url,
                api_key=settings.llm_api_key.get_secret_value().strip(),
                model=settings.llm_model,
                prompt=prompt,
                timeout_s=settings.assistant_timeout_s,
                client=ollama_client,
            )
            if err or reply is None:
                candidates.append(
                    {
                        "candidate": "cloud_llm",
                        "model": settings.llm_model,
                        "language": lang,
                        "status": "unavailable",
                        "runtime_ms": ms,
                        "grounding": None,
                        "response": None,
                        "decision": "deferred",
                        "reason": f"Cloud OpenAI-compatible model '{settings.llm_model}' unavailable ({err}).",
                    }
                )
            else:
                check = verify_grounded_response(reply, facts, lang=lang)
                if check["grounded"] and source_used == "template_fallback":
                    adopted_answer = reply
                    source_used = "cloud_llm"
                candidates.append(
                    {
                        "candidate": "cloud_llm",
                        "model": settings.llm_model,
                        "language": lang,
                        "status": "passed" if check["grounded"] else "ungrounded_rejected",
                        "runtime_ms": ms,
                        "grounding": check,
                        "response": reply if check["grounded"] else None,
                        "decision": "available_verified" if check["grounded"] else "deferred",
                        "reason": (
                            "Passed grounding checks (dates, location, uncertainty and exact numbers)."
                            if check["grounded"]
                            else f"Rejected for ungrounded output (ungrounded numbers={check['ungrounded_numbers']})."
                        ),
                    }
                )

    result = {
        "analysis_id": str(analysis_id),
        "language": lang,
        "question": question,
        "source_used": source_used,
        "answer": adopted_answer,
        "facts": facts,
        "candidates": candidates,
    }
    conn.execute(
        "INSERT INTO ai_evaluations (analysis_id, kind, results) VALUES (%s, 'assistant_comparison', %s)",
        (analysis_id, Jsonb(result)),
    )
    return result
