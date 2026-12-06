"""Pure helpers (no model imports) to move legacy base + increments into salary history.

Used by the lazy conversion on an employee's first salary write and by the one-time data
migration, which runs on historical models.
"""

LEGACY_REASON = "Converted from the first increment (starting salary)"


def convert_legacy(employee, increments, make, user_id=None):
    """Turn the legacy base + increments of one employee into history entries.

    A positive base becomes the `initial` entry (at the joining month) and every increment an
    `increment` entry. With a base of 0 the first increment is the starting salary: the 80,000
    typed as an "increment" for a new hire was really his first salary. Returns the entries made.
    """
    incs = sorted(increments, key=lambda i: (i.effective_date, i.pk))
    made = []
    if employee.base_salary > 0:
        made.append(
            make(
                change_type="initial",
                amount=employee.base_salary,
                month=employee.joining_date.strftime("%Y-%m"),
                reason="",
                user_id=user_id or (incs[0].created_by_id if incs else None),
            )
        )
        rest = incs
    elif incs:
        first, rest = incs[0], incs[1:]
        made.append(
            make(
                change_type="initial",
                amount=first.amount,
                month=first.effective_date.strftime("%Y-%m"),
                reason=LEGACY_REASON,
                user_id=first.created_by_id,
            )
        )
    else:
        return made
    for inc in rest:
        made.append(
            make(
                change_type="increment",
                amount=inc.amount,
                month=inc.effective_date.strftime("%Y-%m"),
                reason=inc.reason,
                user_id=inc.created_by_id,
            )
        )
    return made
