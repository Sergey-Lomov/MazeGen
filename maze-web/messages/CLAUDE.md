# Messages (i18n)

Guidance for `en.json` / `ru.json`. Compile with the command in `AGENTS.md` after editing.

## Contrast warning titles

Title of an `image_export.warning.*low_contrast*` warning: **`<element> is too close to <what it sits on or is compared with>`**. Mirror the existing ones (`marker_fill_low_contrast_floor`, `floor_label_fill_low_contrast_corridor`, `vertical_arrow_low_contrast`, `navigation_text_low_contrast`).

- The subject is the element's name, **without** the word "color" (en "Marker fill is too close to ...", ru "Заливка маркера слишком близка к ...").
- When the other side is a surface (floor, corridor, wall, background), name it with "color": en "... floor color", ru "... к цвету пола". When the other side is a part of the same element or another element (a fill, a border, a plate), name the part as is, no "color": en "... to its plate" / "... to marker fill", ru "... к его подложке" / "... к заливке маркера".
- Never "X color is too close to Y color" / "Цвет X слишком близок к цвету Y" for a new warning.
- The gender and case of "close" follow the subject (ru "близок / близка / близко").
