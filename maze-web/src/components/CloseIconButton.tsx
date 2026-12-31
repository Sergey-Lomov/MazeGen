import { IconActionButton } from "./IconActionButton";
import * as m from "~/paraglide/messages";

/** Shared close action for panels and dialogs. Shows no tooltip; the accessible name stays. */
export function CloseIconButton({ title = m["notifications.close"](), onClick }: { title?: string; onClick: () => void }) {
  return <IconActionButton action="close" title={title} withTooltip={false} onClick={onClick} />;
}
