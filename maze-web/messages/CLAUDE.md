# Messages (i18n)

Guidance for `en.json` / `ru.json`. Compile with the command in `AGENTS.md` after editing.

## Quotation marks

In every message text, quote with straight upper quotes `"..."` (escaped `\"` in JSON), never with the typographic guillemets `«...»` (ru "лапки"), in `ru.json` too: `"Сокращение \"> 0\""`, not `"Сокращение «> 0»"`.

## "Gap" vs "offset"

**Gap** (ru "Зазор") is reserved for the clearance cut around an element where it overlaps something: the cut-out (a real hole, or a stripe painted in the floor color) that separates an element from what lies under or beside it (marker gap, plate gap, teleport gap). **Offset** (ru "Отступ") is a distance used for positioning: how far an element sits from another one or from an edge (arrows from their plate, a label from a cell edge, a callout from its marker). Never call a positioning distance "gap" / "зазор", and never call a cut-out "offset" / "отступ". Padding inside a plate is "margin" / "отступ текста" as the existing text-margin rows say.

## Contrast warning titles

Title of an `image_export.warning.*low_contrast*` warning: **`<element> is too close to <what it sits on or is compared with>`**. Mirror the existing ones (`marker_fill_low_contrast_floor`, `floor_label_fill_low_contrast_corridor`, `vertical_arrow_low_contrast`, `navigation_text_low_contrast`).

- The subject is the element's name, **without** the word "color" (en "Marker fill is too close to ...", ru "Заливка маркера слишком близка к ...").
- When the other side is a surface (floor, corridor, wall, background), name it with "color": en "... floor color", ru "... к цвету пола". When the other side is a part of the same element or another element (a fill, a border, a plate), name the part as is, no "color": en "... to its plate" / "... to marker fill", ru "... к его подложке" / "... к заливке маркера".
- Never "X color is too close to Y color" / "Цвет X слишком близок к цвету Y" for a new warning.
- The gender and case of "close" follow the subject (ru "близок / близка / близко").
