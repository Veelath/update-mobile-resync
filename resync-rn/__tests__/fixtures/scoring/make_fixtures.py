"""Scan results in the current backend format (8e2d75c, scoring-2026-11-30.4) for made-up sample papers, for the phone's tests.

The real backend code reads, splits, rates and scores each paper. Only Gemini is faked (every pair is judged fine), so the findings
come from the fixed rules. No Gemini key is set, no database or network is used. Output: one locked and one unlocked result per paper.
Usage: python make_fixtures.py <backend source folder> <output folder> <paper.docx>...
"""
import asyncio, collections, json, os, sys, logging

BACKEND, OUT, PAPERS = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2]), [os.path.abspath(p) for p in sys.argv[3:]]
os.chdir(BACKEND)
sys.path.insert(0, BACKEND)
os.environ.update(ML_BACKEND="local", VERDICT_CACHE="off", FULL_CHECK="on")
for name in ("GEMINI_API_KEY", "GEMINI_API_KEY_FALLBACK", "GEMINI_API_KEY_FALLBACK_2", "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"):
    os.environ[name] = ""
logging.disable(logging.CRITICAL)

from services import full_check, gemini, v7_explain, v7_scan, objectives, objective_trace, pairing, scan_access
from services.ingestion import DocumentIngestionService
from services.ml_client import ml_client
from services.parser import ManuscriptParserService as P


def verdict():
    return {"severity": "None", "failed_dimension": "none", "coherence_scores": {}, "link_summary": "The two parts follow on from each other.",
            "also_failed": {}, "comparison": {"a_says": "", "b_says": ""}, "highlighted_inconsistencies": [], "recommendations": [],
            "reference_list": [], "bridges": []}


async def fake_batch(items, *a, **k):
    return {item["id"]: verdict() for item in items}


async def fake_pair(*a, **k):
    return verdict()


async def fake_subjects(items, *a, **k):
    return {}


async def fake_summary(*a, **k):
    return "A made-up summary for tests."


async def fake_bridges(items, *a, **k):
    return {item["id"]: [{"section": item.get("role_a"), "placement": "end", "sentence": "This leads into the next part of the study."},
                         {"section": item.get("role_b"), "placement": "start", "sentence": "Building on the previous part, this section continues the study."}]
            for item in items}


async def fake_generate(prompt, *a, **k):
    if "STATEMENTS:" in prompt:
        return {"conflicts": []}
    if "A tool suspects" in prompt:
        return {"results": []}
    return {"facts": []}


v7_explain.explain_batch = fake_batch
v7_explain.explain_pair = fake_pair
v7_explain.check_subjects_batch = fake_subjects
v7_explain.explain_summary = fake_summary
v7_explain.suggest_bridges_batch = fake_bridges
v7_explain._generate = fake_generate


async def scan(path):
    raw, records = await DocumentIngestionService.extract_plaintext_from_upload(open(path, "rb").read(), os.path.basename(path), include_metadata=True)
    parse = P.parse_for_scan(raw, None, records)
    parsed, order = parse["parsed_sections"], parse.get("section_order", list(parse["parsed_sections"]))
    sections, excluded = v7_scan.comparable_sections_report(parsed, order, parse.get("section_roles", {}))
    info = objectives.with_objective_role(sections, parse.get("section_roles", {}))
    roles, objective = info["roles"], info["objective"]
    v7_explain.PAPER_OBJECTIVE.set(objective)
    full = full_check.start(sections)
    ml = ml_client.analyze_v7([{**s, "role": roles.get(s["name"])} for s in sections])
    flow = v7_scan.assemble_flow(sections, ml["pairs"])
    token = gemini.scan_context.set("fixture")
    try:
        findings, recommendations, synthesis = await v7_scan.explain_flow(sections, flow, roles, full_check_task=full)
    finally:
        gemini.scan_context.reset(token)
    pairing.annotate_flow(flow, sections, roles, v7_scan.main_far_pairs(flow, sections, roles), v7_scan.RECOMMENDATION_THRESHOLD)
    dimensions, weights = v7_scan.model_averages(flow)
    score, breakdown = v7_scan.manuscript_score(flow, ml.get("transition_averages"))
    info_pairing = pairing.pairing_summary(flow, sections, roles, excluded, {})
    info_pairing["general_objective"] = objective and {k: objective[k] for k in ("section", "sentence") if k in objective}
    info_pairing["objective_trace"] = objective_trace.public_trace(objective_trace.trace(sections, roles, objective))
    preview = v7_scan.manuscript_preview_sections(sections, parse)
    v7_scan.locate_recommendations(recommendations, preview)
    name = os.path.splitext(os.path.basename(path))[0]
    run_id = f"fixture-{name.split('-')[0].lower()}"
    for index, item in enumerate(recommendations):
        item.setdefault("recommendation_id", f"{run_id}-rec-{index + 1}")
        item.setdefault("recommendation_text", item.get("recommended_revision", ""))
        item.setdefault("recommendation_priority", "Medium")
    result = {
        "status": "completed", "analysis_run_id": run_id, "user_id": "fixture-user", "manuscript_id": f"{run_id}-manuscript",
        "doc_url": os.path.basename(path), "manuscript_title": name, "result_version": "v7",
        "overall_coherence_score": score, "sections_analyzed": [s["name"] for s in sections], "manuscript_sections": preview,
        "access": {"unlocked": False, "unlock_cost": 1, "locked_counts": {"sections": max(0, len(sections) - 1),
                   "recommendations": max(0, len(recommendations) - 2), "citations": 0}},
        "manuscript_flow": flow, "inconsistencies_found": len(findings), "inconsistencies": findings,
        "recommendations": recommendations, "ai_synthesis": synthesis, "citations_audited": 0, "citations": [],
        "score_breakdown": {"overall_score": score, "band": v7_scan.band(score), "cross_chapter_coherence_score": score,
                            "citation_integrity_score": None, "dimensions": dimensions, "dimension_weights": weights,
                            "dimension_breakdown": breakdown,
                            "citation_detail": {"well_formed_ratio": 0, "link_resolution_rate": 0, "cross_match_score": 0, "total_entries": 0}},
        "dimension_breakdown": breakdown, "structure_note": None, "pairing": info_pairing,
        "scoring": v7_scan.scoring_summary(flow, breakdown, (synthesis or {}).get("review_status")),
        "rescan_unchanged": False, "ai_text_indicator": None, "credits_remaining": 13, "db_save_status": "success",
        "notification_dispatched": False,
    }
    result = json.loads(json.dumps(result, default=str))
    unlocked = json.loads(json.dumps(result))
    unlocked["access"] = {"unlocked": True, "unlock_cost": 1, "locked_counts": {"sections": 0, "recommendations": 0, "citations": 0}}
    locked = scan_access.scan_view(result)
    os.makedirs(OUT, exist_ok=True)
    short = name.split("-")[0].lower()
    for label, data in (("locked", locked), ("unlocked", unlocked)):
        with open(os.path.join(OUT, f"{short}.{label}.json"), "w", encoding="utf-8") as handle:
            json.dump(data, handle, ensure_ascii=False, indent=1)
    kinds = collections.Counter(r.get("kind") for r in recommendations)
    severities = collections.Counter(p.get("severity") for p in flow)
    cap = (result["scoring"] or {}).get("score_cap") or {}
    print(f"{short}: score {score} | cap {cap.get('applied')} {cap.get('grade')} | sections {len(sections)} | pairs {len(flow)} {dict(severities)} "
          f"| recs {dict(kinds)} | objective {bool(objective)} | version {(result['scoring'] or {}).get('scoring_version')}")


async def main():
    for path in PAPERS:
        await scan(path)


asyncio.run(main())
