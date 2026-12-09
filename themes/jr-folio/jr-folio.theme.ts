// The jr-folio theme. `astryx experimental theme editor` wrote this file once and never changes it again.
// The checked settings live in jr-folio.settings.json and the generated jr-folio.settings.ts;
// change them with `astryx experimental theme editor set jr-folio ...`. Add your own changes below: they win over the settings.
import {defineTheme} from '@astryxdesign/core/theme';
import {jrFolioSettings} from './jr-folio.settings';

export const jrFolioTheme = defineTheme({
  extends: jrFolioSettings,
  name: 'jr-folio',
});
