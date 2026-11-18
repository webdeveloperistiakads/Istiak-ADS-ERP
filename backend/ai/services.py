"""Daily report summaries. Only the report's own text is sent: items and day note, never
names, salary, credentials or other records."""

import hashlib
import logging

from django.conf import settings

from ai import client as ai_client
from ai.models import ReportSummary

log = logging.getLogger(__name__)

UNAVAILABLE = "summary not available"
MAX_CHARS = 1200
SYSTEM = (
    "You summarize an employee's daily work report for their manager. "
    "Write one or two short plain sentences. Use only the facts in the report. "
    "No greeting, no lists, no advice."
)


def report_text(report) -> str:
    """The text sent to the AI: done items, upcoming items and the day note, nothing else."""
    from reports.models import ReportItem

    # Unscoped on purpose: this also runs from on_commit, outside the request's tenant context.
    items = ReportItem.all_companies.filter(daily_report=report).order_by("list_kind", "ordinal")
    done = [i.text for i in items if i.list_kind == "done"]
    upcoming = [i.text for i in items if i.list_kind == "upcoming"]
    parts = []
    if done:
        parts.append("Done today:\n" + "\n".join(f"- {t}" for t in done))
    if upcoming:
        parts.append("Planned next:\n" + "\n".join(f"- {t}" for t in upcoming))
    if report.day_note.strip():
        parts.append("Note: " + report.day_note.strip())
    return "\n\n".join(parts)


def summarize_report(report) -> str:
    """Stored summary for a submitted report, calling the AI only when the text is new.
    Never raises: a down or slow AI gives UNAVAILABLE and stores nothing (retried later)."""
    if report.status != "submitted":
        return UNAVAILABLE
    text = report_text(report)
    if not text:
        return UNAVAILABLE
    digest = hashlib.sha256(text.encode()).hexdigest()
    stored = ReportSummary.all_companies.filter(daily_report=report).first()
    if stored and stored.source_sha256 == digest:
        return stored.text
    try:
        answer = ai_client.get_client().complete(SYSTEM, text)
    except ai_client.AIUnavailable as e:
        log.warning("AI summary unavailable for report %s: %s", report.public_id, e)
        return UNAVAILABLE
    except Exception:  # never let the AI break a report
        log.exception("AI summary failed for report %s", report.public_id)
        return UNAVAILABLE
    answer = answer[:MAX_CHARS]
    if stored:
        stored.source_sha256, stored.text, stored.model = digest, answer, settings.AI_MODEL
        stored.save(update_fields=["source_sha256", "text", "model", "updated_at"])
    else:
        ReportSummary.all_companies.create(
            company_id=report.company_id,
            daily_report=report,
            source_sha256=digest,
            model=settings.AI_MODEL,
            text=answer,
        )
    return answer


def summarize_after_submit(report_pk):
    """on_commit hook: the report is already saved, so any AI problem only skips the summary."""
    from reports.models import DailyReport

    report = DailyReport.all_companies.filter(pk=report_pk).first()
    if report is not None:
        summarize_report(report)


def stored_summary(report) -> str:
    """The saved summary for display; never calls the AI."""
    try:
        return report.ai_summary.text
    except ReportSummary.DoesNotExist:
        return UNAVAILABLE
