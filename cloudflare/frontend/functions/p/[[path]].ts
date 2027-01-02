// Pages Function: link preview for /p/:token, the page a relative keeps.
// Real users get the full SPA; chat apps and crawlers get the ask card.
import { handleOg, OG_CARDS } from '../_shared/og';

export const onRequestGet: PagesFunction = (context) =>
  handleOg(context as any, OG_CARDS.herPage);
