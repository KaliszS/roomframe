const en = {
	tagline: 'Interior viewer driven by a single JSON file',
	views: 'Views',
	hint: 'Drag to orbit. Scroll or pinch to zoom, right-drag or two fingers to pan. Double-click the floor to stand there.',
	design: 'Design',
	load: 'Load file',
	paste: 'Paste JSON',
	save: 'Download',
	copy: 'Copy',
	options: 'Options',
	custom: 'Custom colour',
	showCodes: 'Show colour codes',
	models: '3D models',
	addModel: 'Add model (.glb)',
	remove: 'Remove',
	rotation: 'Rotation',
	display: 'Display',
	dimensions: 'Dimensions and labels',
	cutaway: 'Fade walls facing the camera',
	quality: 'High quality (soft shadows in corners)',
	designFile: 'Design file',
	furniture: 'Furniture',
	editStart: 'Move furniture',
	editDone: 'Done',
	editHint: 'Tap a piece of furniture and drag it.',
	addFurniture: 'Add furniture…',
	undo: 'Undo',
	duplicate: 'Duplicate',
	collides: 'Overlaps something',
	width: 'Width',
	depth: 'Depth',
	customLayout: 'Custom layout',
	dimsShort: 'Dimensions',
	panelHide: 'Hide panel',
	panelShow: 'Show panel',
	cutShort: 'Cutaway',
	examples: 'Examples',
	noOptions: 'This design has no options to choose from.',
	area: 'Floor area',
	height: 'Height',
	volume: 'Volume',
	perimeter: 'Perimeter',
	walls: 'Walls without openings',
	language: 'Language',
	loaded: 'Loaded: {name}',
	copied: 'Design copied to the clipboard.',
	copyFailed: 'Copying failed.',
	downloadBlocked: 'Download blocked here. Use Copy instead.',
	invalidJson: 'This is not valid JSON.',
	invalidDesign: 'The design has problems:',
	cancel: 'Cancel',
	apply: 'Load',
	pasteHelp: 'Paste the contents of a design file.',
	dropHere: 'Drop a design (.json) or model (.glb)',
	modelAdded: 'Model added. Set its position below.',
	about: 'About the format',
	aboutText:
		'A design file describes the room outline and openings, a material library, kitchen runs built from modules, furniture from the catalog, camera views and the options shown in this panel.',
	schema: 'JSON Schema',
	loading: 'Loading the 3D view…',
	noWebgl: 'This device cannot show 3D graphics (WebGL is not available).'
};

type Dict = typeof en;

const pl: Dict = {
	tagline: 'Podgląd wnętrz z jednego pliku JSON',
	views: 'Widoki',
	hint: 'Przeciągaj, aby obracać. Kółko lub dwa palce: przybliżanie, prawy przycisk lub dwa palce: przesuwanie. Dwuklik na podłodze: stań w tym miejscu.',
	design: 'Projekt',
	load: 'Wczytaj plik',
	paste: 'Wklej JSON',
	save: 'Pobierz',
	copy: 'Kopiuj',
	options: 'Opcje',
	custom: 'Własny kolor',
	showCodes: 'Pokaż kody kolorów',
	models: 'Modele 3D',
	addModel: 'Dodaj model (.glb)',
	remove: 'Usuń',
	rotation: 'Obrót',
	display: 'Wyświetlanie',
	dimensions: 'Wymiary i opisy',
	cutaway: 'Przenikanie ścian od strony kamery',
	quality: 'Wysoka jakość (miękkie cienie w narożnikach)',
	designFile: 'Plik projektu',
	furniture: 'Meble',
	editStart: 'Przesuń meble',
	editDone: 'Gotowe',
	editHint: 'Dotknij mebla i przeciągnij go.',
	addFurniture: 'Dodaj mebel…',
	undo: 'Cofnij',
	duplicate: 'Powiel',
	collides: 'Nachodzi na coś',
	width: 'Szer.',
	depth: 'Gł.',
	customLayout: 'Własne ustawienie',
	dimsShort: 'Wymiary',
	panelHide: 'Zwiń panel',
	panelShow: 'Pokaż panel',
	cutShort: 'Przekrój',
	examples: 'Przykłady',
	noOptions: 'Ten projekt nie ma opcji do wyboru.',
	area: 'Powierzchnia',
	height: 'Wysokość',
	volume: 'Kubatura',
	perimeter: 'Obwód',
	walls: 'Ściany bez otworów',
	language: 'Język',
	loaded: 'Wczytano: {name}',
	copied: 'Projekt skopiowany do schowka.',
	copyFailed: 'Nie udało się skopiować.',
	downloadBlocked: 'Pobieranie jest tu zablokowane. Użyj „Kopiuj”.',
	invalidJson: 'To nie jest poprawny JSON.',
	invalidDesign: 'Projekt zawiera błędy:',
	cancel: 'Anuluj',
	apply: 'Wczytaj',
	pasteHelp: 'Wklej zawartość pliku projektu.',
	dropHere: 'Upuść projekt (.json) lub model (.glb)',
	modelAdded: 'Dodano model. Ustaw jego położenie poniżej.',
	about: 'O formacie',
	aboutText:
		'Plik projektu opisuje obrys pomieszczenia i otwory, bibliotekę materiałów, kuchnię z modułów, meble z katalogu, widoki kamery oraz opcje widoczne w tym panelu.',
	schema: 'Schemat JSON',
	loading: 'Wczytywanie widoku 3D…',
	noWebgl: 'To urządzenie nie wyświetli grafiki 3D (brak WebGL).'
};

const dicts: Record<string, Dict> = { en, pl };
export const LANGS = ['en', 'pl'] as const;
export type Lang = (typeof LANGS)[number];

export const i18n = $state<{ lang: Lang }>({ lang: 'en' });

export function t(key: keyof Dict, vars: Record<string, string> = {}): string {
	const s = dicts[i18n.lang]?.[key] ?? en[key];
	return s.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
}

const KEY = 'roomframe.lang';

export function initLang() {
	let saved: string | null = null;
	try {
		saved = localStorage.getItem(KEY);
	} catch {
		/* storage unavailable */
	}
	const pick = saved ?? (navigator.language || 'en').slice(0, 2).toLowerCase();
	i18n.lang = (LANGS as readonly string[]).includes(pick) ? (pick as Lang) : 'en';
	document.documentElement.lang = i18n.lang;
}

export function setLang(l: Lang) {
	i18n.lang = l;
	document.documentElement.lang = l;
	try {
		localStorage.setItem(KEY, l);
	} catch {
		/* storage unavailable */
	}
}
