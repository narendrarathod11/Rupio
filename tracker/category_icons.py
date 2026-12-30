"""Choose distinct Bootstrap Icons for categories from their names."""

from hashlib import sha256


# Each entry is a set of name fragments followed by suitable icon choices.
# The alternatives let categories with related names keep distinct icons.
_NAME_ICON_RULES = (
    (("business", "company", "office"), ("bi-briefcase", "bi-building", "bi-people")),
    (("freelanc", "contract", "consult"), ("bi-laptop", "bi-code-slash", "bi-person-workspace")),
    (("invest", "stock", "share", "dividend"), ("bi-graph-up-arrow", "bi-bar-chart-line", "bi-piggy-bank")),
    (("salary", "payroll", "wage", "paycheck"), ("bi-wallet2", "bi-cash-stack", "bi-bank")),
    (("bonus", "reward", "gift"), ("bi-gift", "bi-stars", "bi-award")),
    (("rent", "housing", "home", "house", "mortgage"), ("bi-house", "bi-house-door", "bi-building")),
    (("food", "dining", "restaurant", "grocer", "grocery", "meal", "coffee", "cafe"), ("bi-egg-fried", "bi-cup-hot", "bi-basket2", "bi-fork-knife")),
    (("transport", "travel", "fuel", "cab", "commute", "auto", "car", "vehicle"), ("bi-car-front", "bi-bus-front", "bi-bicycle", "bi-airplane")),
    (("bill", "utilit", "electric", "water", "internet", "wifi", "phone", "gas"), ("bi-receipt", "bi-lightning-charge", "bi-droplet", "bi-wifi", "bi-phone")),
    (("shop", "cloth", "apparel", "retail", "fashion"), ("bi-bag", "bi-bag-heart", "bi-tags", "bi-shop")),
    (("health", "medical", "pharma", "doctor", "fitness", "wellness"), ("bi-heart-pulse", "bi-capsule", "bi-hospital", "bi-bandaid")),
    (("entertain", "movie", "cinema", "music", "game", "stream", "concert"), ("bi-ticket-perforated", "bi-film", "bi-music-note-beamed", "bi-controller")),
    (("educat", "book", "course", "tuition", "school", "learn"), ("bi-mortarboard", "bi-book", "bi-journal-bookmark", "bi-pencil-square")),
    (("software", "cloud", "subscri", "saas", "hosting", "app"), ("bi-cloud", "bi-laptop", "bi-hdd-network", "bi-window-stack")),
    (("pet", "vet", "animal"), ("bi-paw", "bi-heart", "bi-house-heart")),
    (("tax", "fee", "charge"), ("bi-percent", "bi-receipt", "bi-cash-coin")),
    (("saving", "emergency", "fund"), ("bi-piggy-bank", "bi-safe2", "bi-wallet")),
    (("other", "misc", "general"), ("bi-three-dots", "bi-box-seam", "bi-question-circle")),
)

_FALLBACK_ICONS = (
    "bi-tag", "bi-box", "bi-compass", "bi-lightbulb", "bi-globe2",
    "bi-gear", "bi-key", "bi-shield-check", "bi-camera", "bi-tree",
    "bi-flower1", "bi-palette", "bi-tools", "bi-calendar-event",
    "bi-bell", "bi-bookmark", "bi-clipboard2", "bi-archive",
    "bi-rocket-takeoff", "bi-umbrella", "bi-wallet", "bi-currency-exchange",
    "bi-bar-chart", "bi-activity", "bi-stars", "bi-puzzle",
)


def category_icon_for_name(name, category_type="expense"):
    """Return the default icon suggested by a category name."""
    normalized_name = str(name or "").strip().lower()
    if not normalized_name:
        return "bi-tag"
    for keywords, icons in _NAME_ICON_RULES:
        if any(keyword in normalized_name for keyword in keywords):
            return icons[0]

    # Keep the fallback calculation small enough to mirror in the live form.
    identity = f"{category_type}:{normalized_name}"
    start = 0
    for character in identity:
        start = (start * 31 + ord(character)) % len(_FALLBACK_ICONS)
    return _FALLBACK_ICONS[start]


def category_icon_picker_data():
    """Return the public name rules used by the category form preview."""
    return {
        "rules": [{"keywords": keywords, "icons": icons} for keywords, icons in _NAME_ICON_RULES],
        "fallbacks": _FALLBACK_ICONS,
    }


def category_icon_classes(categories):
    """Return a stable, distinct icon class for each category row.

    Known terms get semantically relevant icons. Alternative icons and a
    deterministic fallback pool prevent duplicate icons for one user's
    categories, including categories whose names are added in the future.
    """
    rows = list(categories)
    rows.sort(key=lambda row: (str(row["name"]).casefold(), row["category_type"], row["pk"]))
    assigned = {}
    used_icons = set()

    for row in rows:
        name = str(row["name"] or "").strip().casefold()
        category_type = row["category_type"]
        candidates = []
        for keywords, icons in _NAME_ICON_RULES:
            if any(keyword in name for keyword in keywords):
                candidates.extend(icons)

        # Make similarly named categories with no specific rule deterministic
        # while still giving every new name its own icon when the catalog allows.
        identity = f"{category_type}:{name}"
        start = int.from_bytes(sha256(identity.encode("utf-8")).digest()[:4], "big") % len(_FALLBACK_ICONS)
        candidates.extend(_FALLBACK_ICONS[start:] + _FALLBACK_ICONS[:start])

        icon = next((candidate for candidate in candidates if candidate not in used_icons), None)
        if icon is None:
            # Extremely large category sets can outgrow the icon catalog.
            # Keep selection deterministic in that unlikely case.
            icon = candidates[start % len(candidates)]
        assigned[row["pk"]] = icon
        used_icons.add(icon)

    return assigned
