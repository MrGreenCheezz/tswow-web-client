/**
 * The options this client actually honours, and how they travel.
 *
 * Deliberately short. An option that nothing reads is worse than no option: it teaches the player
 * that the settings window does not work. Every entry below is wired to something on screen, and
 * the list grows when a feature grows, not before.
 *
 * The blob is JSON. The original client's config cache is a `.wtf` file whose exact layout is not
 * discoverable from anything in this repo — no FrameXML writer, no packet, no reference client —
 * so interoperating with a retail client on the same account was never on the table. What is on
 * the table is the settings following the *account* rather than the browser profile, which is what
 * the eight slots are for.
 *
 * DOM-free: this is the part with the defaults and the clamping in it.
 */

import { ENHANCED_PRESET_REVISION, ENHANCED_PRESET_REVISION_SETTING, migrateEnhancedPreset, readsAsEnhancedProfile } from "./EnhancedPresetRevision.js";

export type SettingKind = "boolean" | "number";

export const SETTING_GROUPS = ["Игра", "Графика", "Эффекты", "Интерфейс", "Звук", "Чат"] as const;
export type SettingGroup = typeof SETTING_GROUPS[number];

export interface SettingDefinition {
  id: string;
  label: string;
  hint?: string | undefined;
  kind: SettingKind;
  fallback: boolean | number;
  /** Numbers only. */
  min?: number | undefined;
  max?: number | undefined;
  step?: number | undefined;
  /**
   * 26.10 (owner: "the sliders are confusing, especially light and quality, where the value 3 is confusing
   * altogether"): what each step of a number that is really a choice is called, from `min` by `step`. The control shows
   * the name, not the number.
   */
  labels?: readonly string[] | undefined;
  /** Which group the window draws it under. */
  group: SettingGroup;
  /**
   * Drawn by the window it belongs to rather than by the settings window.
   *
   * Stored, clamped and carried on the account blob exactly like the rest — only the control is
   * somewhere else, because that is where the original client puts it. The alternative is two
   * checkboxes for one value on two screens, which is how a settings window stops being believed.
   */
  ownWindow?: boolean | undefined;
}

export const SETTING_DEFINITIONS: readonly SettingDefinition[] = [
  {
    id: "chatBubbles", label: "Пузыри над головами", group: "Игра", kind: "boolean", fallback: true,
    hint: "Что говорят рядом — над головой говорящего, а не только в чате.",
  },
  {
    id: "floatingCombatText", label: "Всплывающий урон", group: "Игра", kind: "boolean", fallback: true,
    hint: "Числа урона и лечения поднимаются над тем, кто их получил.",
  },
  {
    id: "plateEnemies", label: "Таблички над врагами", group: "Игра", kind: "boolean", fallback: true,
    hint: "Имя, уровень, здоровье и полоса каста над всем, что можно ударить.",
  },
  {
    id: "plateCastBars", label: "Полоса каста на табличке цели", group: "Игра", kind: "boolean", fallback: true,
    hint: "ShowVKeyCastbar: заклинание цели под её табличкой.",
  },
  {
    id: "plateClassColours", label: "Цвет класса на табличках врагов", group: "Игра", kind: "boolean", fallback: false,
    hint: "ShowClassColorInNameplate: вражеские игроки цветом класса, а не красным.",
  },
  {
    id: "plateOverlap", label: "Таблички могут перекрываться", group: "Игра", kind: "boolean", fallback: true,
    hint: "nameplateAllowOverlap: без этого таблички расходятся вверх, как в старых версиях.",
  },
  {
    id: "plateFriends", label: "Таблички над союзниками", group: "Игра", kind: "boolean", fallback: false,
    hint: "В городе это табличка над каждым стражником и каждым прохожим, поэтому выключено.",
  },
  {
    id: "renderScale", label: "Масштаб отрисовки, %", group: "Графика", kind: "number", fallback: 100,
    min: 50, max: 100, step: 5,
    hint: "Мир рисуется в этой доле от размера окна и растягивается. Ниже 100 — быстрее и мягче.",
  },
  {
    // 12.15 (owner, 12.10, decision 0.4d): useful, but off until the player turns it on.
    id: "autoQuality", label: "Автокачество графики", group: "Графика", kind: "boolean", fallback: false,
    hint: "При долгой просадке кадров клиент сам опускает масштаб отрисовки не ниже 40% и возвращает его, когда запас держится. Ручной масштаб выше — потолок, а не приказ.",
  },
  {
    // 25.10: the world and the interface each run their own loop since ARC-2 (FrameLimit.ts).
    id: "frameLimit", label: "Ограничение кадров", group: "Графика", kind: "number", fallback: 72,
    min: 0, max: 240, step: 6,
    hint: "Больше кадров в секунду мир и интерфейс не рисуют: меньше нагрузка на процессор и видеокарту. 0 — по частоте монитора. В свёрнутом окне — 10.",
  },
  {
    // 22.10 (12.14): read once at the page's start (main.ts, RenderWorkerStart.ts `renderWorkerChosen`); 0 picks by the
    // device — a worker in the desktop app (P-cores), the page in a browser (the worker would fall to E-cores).
    id: "renderWorker", label: "Где рисуется мир", group: "Графика", kind: "number", fallback: 0,
    min: 0, max: 2, step: 1, labels: ["Само", "Отдельный поток", "На странице"], // 26.10
    hint: "«Само»: в приложении — в отдельном потоке, в браузере — на странице. «Отдельный поток»: интерфейс не ждёт мир. «На странице»: всё в одном потоке. Действует после перезапуска.",
  },
  {
    // 05.10-7.20: 3 is "comparison" («сравнение») (LightingQuality.ts LIGHTING_QUALITY_COMPARISON) — after 2 so a saved
    // 0, 1 or 2 keeps its meaning. The default is the highest quality, 2 (owner, 12.10, decision 0.4e).
    id: "lightingQuality", label: "Качество освещения", group: "Графика", kind: "number", fallback: 2,
    min: 0, max: 3, step: 1, labels: ["Как в оригинале", "Мягкое", "Полное", "Оригинал + тени"], // 26.10
    hint: "«Как в оригинале» — свет клиента 3.3.5. «Мягкое» — тёплый свет и фонари. «Полное» — больше источников света и детальные тени (по умолчанию). «Оригинал + тени» — для сравнения: исходный свет оригинала, к которому добавлены только тени.",
  },
  {
    id: "wmoOcclusion", label: "Скрывать невидимые помещения", group: "Графика", kind: "boolean", fallback: true,
    hint: "Порталы зданий не рисуют комнаты за стенами. Выключить — оставить только отсечение по дальности.",
  },
  {
    id: "characterAtlasAnisotropy", label: "Чёткость текстур персонажей", group: "Графика", kind: "boolean", fallback: false,
    hint: "Сохраняет детали одежды и кожи при взгляде под углом. Может увеличить нагрузку на видеокарту.",
  },
  {
    id: "experimentalAerialHeightFog", label: "Атмосферная дымка", group: "Эффекты", kind: "boolean", fallback: false,
    hint: "Смягчает дальний пейзаж и подсвечивает дымку со стороны солнца. Сохраняет цвета и погоду текущей зоны.",
  },
  {
    id: "experimentalTerrainMicroNormals", label: "Микрорельеф земли", group: "Эффекты", kind: "boolean", fallback: true,
    hint: "Свет подчёркивает мелкие неровности камня, земли и дорог. Вдали эффект плавно ослабевает.",
  },
  {
    // 22.10 (7.47): parallax and derived normals on the ground; drawn on the enhanced lighting levels only.
    id: "experimentalTerrainRelief", label: "Объём земли", group: "Эффекты", kind: "boolean", fallback: true,
    hint: "Камни, мостовая и трещины на земле вблизи выглядят объёмными и отбрасывают мелкие тени. Только с улучшенным освещением; немного нагружает видеокарту.",
  },
  {
    // 22.10 (7.47 stage 2): the same relief on building surfaces (WMO); enhanced lighting levels only.
    id: "experimentalWmoRelief", label: "Объём зданий", group: "Эффекты", kind: "boolean", fallback: true,
    hint: "Каменная кладка, кирпич, черепица и доски на стенах и мостовые городов вблизи выглядят объёмными. Только с улучшенным освещением; немного нагружает видеокарту.",
  },
  {
    // 23.10 (7.47 stage 3): the same relief on the world's doodads (M2); enhanced lighting levels only.
    id: "experimentalModelRelief", label: "Объём предметов", group: "Эффекты", kind: "boolean", fallback: true,
    hint: "Камни и скалы, стволы деревьев, заборы, бочки, ящики и другие предметы мира вблизи выглядят объёмными. Листва и персонажи не меняются. Только с улучшенным освещением; немного нагружает видеокарту.",
  },
  {
    // 25.10 (7.47): the relief maps of the ground, the buildings and the doodads from a neural network
    // (tools/neural-relief.mjs) where the gateway has them; the brightness relief elsewhere.
    id: "experimentalNeuralRelief", label: "Нейросетевой объём", group: "Эффекты", kind: "boolean", fallback: false,
    hint: "Опыт: рельеф земли, зданий и предметов по картам, которые нейросеть построила по самим текстурам, — камень отличается от тёмных швов и пятен краски. Действует вместе с тремя «Объёмами»; где карт нет, рельеф прежний.",
  },
  {
    // 24.10 (7.47): one multiplier over the three relief leaves (ReliefStrength.ts) — a uniform shared by
    // every relief program, so moving it recompiles and rebuilds nothing; 100 is exactly the look before it.
    id: "reliefStrength", label: "Сила объёма, %", group: "Эффекты", kind: "number", fallback: 100,
    min: 0, max: 300, step: 25,
    hint: "Насколько выражен объём земли, зданий и предметов: 100 — нынешний вид, 200–300 — заметно глубже. Только с улучшенным освещением; не действует, пока выключены все три «Объёма».",
  },
  {
    id: "experimentalWaterFresnel", label: "Отражения на воде", group: "Эффекты", kind: "boolean", fallback: true,
    hint: "Поверхность сильнее отражает свет при взгляде вдоль воды и остаётся прозрачнее при взгляде сверху.",
  },
  {
    id: "experimentalWaterMicroWaves", label: "Рябь на воде", group: "Эффекты", kind: "boolean", fallback: true,
    hint: "Мелкие волны оживляют поверхность рек, озёр и моря.",
  },
  {
    id: "experimentalWaterSunSparkle", label: "Солнечные блики на воде", group: "Эффекты", kind: "boolean", fallback: true,
    hint: "Добавляет мерцающую дорожку отражённого солнца. Под водой блики затухают.",
  },
  {
    id: "experimentalWaterFoam", label: "Пена у берега", group: "Эффекты", kind: "boolean", fallback: true,
    hint: "Тонкая движущаяся полоска пены появляется на мелководье.",
  },
  {
    id: "experimentalVegetationWind", label: "Ветер в листве и траве", group: "Эффекты", kind: "boolean", fallback: true,
    hint: "Листья, цветы и трава слегка колышутся на ветру.",
  },
  // Wind, weather and ambient life (AtmosphereEffects.ts). None of these is in the original
  // client; each is its own switch, the "Enhanced graphics" («Улучшенная графика») preset turns them all on and the
  // comparison profile turns them all off.
  {
    id: "experimentalWindGusts", label: "Порывы ветра", group: "Эффекты", kind: "boolean", fallback: false,
    hint: "Один ветер на всю округу: порывы волнами проходят по траве, деревья клонятся, в непогоду сильнее. Нужен «Ветер в листве и траве».",
  },
  {
    id: "experimentalRainStreaks", label: "Косой дождь и метель", group: "Эффекты", kind: "boolean", fallback: false,
    hint: "Дождь, снег и песок летят по ветру, капли вытягиваются в струи, вдали видна пелена дождя.",
  },
  {
    id: "experimentalRainSplashes", label: "Брызги и круги от капель", group: "Эффекты", kind: "boolean", fallback: false,
    hint: "Капли разбиваются о землю рядом с персонажем и расходятся кругами по воде и лужам.",
  },
  {
    id: "experimentalWetSurfaces", label: "Мокрая земля в дождь", group: "Эффекты", kind: "boolean", fallback: false,
    hint: "Под дождём земля темнеет, блестит и собирает лужи, а после дождя постепенно высыхает.",
  },
  {
    id: "experimentalLightning", label: "Молнии в грозу", group: "Эффекты", kind: "boolean", fallback: false,
    hint: "Во время грозы небо вспыхивает, вдали бьют молнии. Только когда сервер присылает грозу.",
  },
  {
    id: "experimentalAmbientMotes", label: "Пыльца, светлячки и листопад", group: "Эффекты", kind: "boolean", fallback: false,
    hint: "Иногда на солнечных полянах проплывает пыльца (ярче всего утром и вечером), ночью над травой мерцают светлячки, под деревьями падают листья.",
  },
  {
    // 15.11 (7.40, the owner's wish of 22.10): mist and air by the kind of place (ZoneAtmosphere.ts). Not Wow.exe's:
    // drawn on the enhanced lighting levels only — on "As in the original" («Как в оригинале») and "Original + shadows"
    // («Оригинал + тени») nothing of it exists. Off by default and outside the enhanced preset until the owner has
    // judged it (follow-up of 15.11).
    id: "experimentalZoneAtmosphere", label: "Атмосфера зон", group: "Эффекты", kind: "boolean", fallback: false,
    hint: "Опыт: туман и воздух по месту — низкий туман в низинах и над водой болот, дымка над морем у побережья, вечерняя дымка и сильнее лучи в лесу, спёртый воздух и пыль в пещерах и шахтах, позёмка на снежных высотах. Только с улучшенным освещением.",
  },
  {
    // 15.11 (7.40): one multiplier over "Zone atmosphere" («Атмосфера зон»); 100 is the tuned look, 0 leaves it on but
    // invisible.
    id: "zoneAtmosphereStrength", label: "Сила атмосферы зон, %", group: "Эффекты", kind: "number", fallback: 100,
    min: 0, max: 200, step: 25,
    hint: "Насколько густы туман, дымка и позёмка «Атмосферы зон»: 100 — настроенный вид, 200 — вдвое гуще. Не действует, пока «Атмосфера зон» выключена.",
  },
  {
    // The client's own weather loops and a thunder clap after each lightning strike
    // (WeatherSound.ts). Obeys the ambience slider; OFF plays nothing.
    id: "experimentalWeatherSounds", label: "Звуки грозы и ветра", group: "Эффекты", kind: "boolean", fallback: false,
    hint: "Шум дождя, снегопада и песчаной бури, ветер в непогоду и гром после каждой молнии — с задержкой по расстоянию. Громкость — ползунок «Окружение».",
  },
  {
    // The original client's own underwater view, ported from the reference client's overlay: a
    // depth tint and the waterline that sweeps across the screen as the eye crosses the surface.
    // On by default — it is what the client looks like under water, not an addition to it — and
    // off restores the exact frame that pre-dates it, without an extra draw call.
    id: "underwaterOverlay", label: "Эффект под водой", group: "Эффекты", kind: "boolean", fallback: true,
    hint: "Добавляет оттенок глубины и мягкую границу поверхности при погружении камеры.",
  },
  {
    // The original client's own `ffxGlow`, and its strength is authored per zone in
    // `LightParams.Glow` rather than chosen here: Stormwind 0.30, Elwynn 0.65, Darnassus 1.00,
    // Ironforge and Dalaran exactly 0. On by default — the owner asked for the WoW look — while
    // its switch remains independent of the solar-rays leaf. The exact direct pre-P4 path is used
    // only when both post-process leaves are off.
    id: "fullscreenGlow", label: "Полноэкранное свечение", group: "Эффекты", kind: "boolean", fallback: true,
    hint: "Мягкое сияние вокруг ярких участков. Сила свечения зависит от текущей зоны.",
  },
  {
    id: "godRays", label: "Солнечные лучи", group: "Эффекты", kind: "boolean", fallback: false,
    hint: "Солнечный свет пробивается сквозь силуэты деревьев и зданий. Требует качества освещения 1 или 2.",
  },
  {
    // The owner's ask: shafts more pronounced than the quality ceiling allows, without touching the
    // cinematic slider that scales grade, bloom and haze along with them. A multiplier over that
    // ceiling on both shaft paths (the classic radial pass and CinematicPost's march); 100 is
    // exactly the look before the slider existed, and the leaf's own switch still decides whether
    // the effect runs, so this reads nothing while "Sun rays" («Солнечные лучи») is off.
    id: "godRayStrength", label: "Сила солнечных лучей, %", group: "Эффекты", kind: "number", fallback: 100,
    min: 25, max: 300, step: 25,
    hint: "Усиливает солнечные лучи поверх потолка качества освещения: 100 — нынешний вид, 300 — самые выраженные. Не действует, пока выключены «Солнечные лучи».",
  },
  {
    id: "experimentalFantasyGlow", label: "Свечение магии и лавы", group: "Эффекты", kind: "boolean", fallback: true,
    hint: "Делает ярче светящиеся части заклинаний и раскалённые поверхности.",
  },
  {
    // 23.10 (6.27): the enhanced look of spell effects (SpellParticleLook.ts, SpellLights.ts); off is Wow.exe's.
    id: "experimentalLivingSpells", label: "Живые эффекты заклинаний", group: "Эффекты", kind: "boolean", fallback: false,
    hint: "Плавная смена кадров у частиц, мягкий край у земли, яркое свечение и свет от заклинаний на окружение.",
  },  {
    // 26.10 (6.27, test version for the owner): a spell's emitters spawn twice the particles at 0.6 of their opacity
    // (SpellDensity.ts). Off by default and outside the enhanced preset until the owner has looked at it.
    id: "experimentalSpellDensity", label: "Плотные эффекты заклинаний (опыт)", group: "Эффекты", kind: "boolean", fallback: false,
    hint: "Опыт: у заклинаний вдвое больше частиц, каждая прозрачнее — облака, искры и шлейфы гуще и плавнее, а не отдельные карточки. Руны и кольца на земле не меняются. Немного больше работы процессору.",
  },  {
    // 26.10 (6.27, test version): a soft glowing ribbon behind each missile that has particles (MissileTrails.ts).
    id: "experimentalMissileTrails", label: "Шлейфы снарядов (опыт)", group: "Эффекты", kind: "boolean", fallback: false,
    hint: "Опыт: за огненным шаром, ледяной стрелой и другими светящимися снарядами тянется мягкий след их цвета и тает за четверть секунды. Стрелы и пули без изменений.",
  },
  {
    // 26.10: a small golden beam over each body this character may loot (LootBeams.ts); not in Wow.exe.
    id: "experimentalLootBeams", label: "Лучи над добычей", group: "Эффекты", kind: "boolean", fallback: true,
    hint: "Над телами, которые можно обыскать, стоит небольшой золотой луч. Гаснет, когда добыча забрана.",
  },


  {
    // 23.10 (7.48): effect textures from the gateway's HD set (HdEffectTextures.ts); off is the client's own textures.
    id: "experimentalSharpEffectTextures", label: "Чёткие текстуры эффектов", group: "Эффекты", kind: "boolean",
    fallback: false,
    hint: "Текстуры частиц и заклинаний, увеличенные нейросетью в 2–4 раза. Нужен набор, собранный на сервере.",
  },
  {
    // 3.63: the stock interface's pictures from the gateway's ui HD set (HdUiTextures.ts).
    id: "experimentalSharpUiTextures", label: "Чёткий интерфейс", group: "Эффекты", kind: "boolean",
    fallback: true,
    hint: "Рамки, кнопки и окна, увеличенные нейросетью. Нужен набор, собранный на сервере. Применится после перезагрузки страницы.",
  },
  {
    // 23.10 (7.48): ground and building textures from the gateway's world HD set, BC7 on the GPU (HdWorldTextures.ts).
    // 24.10 (7.48 step 3): and the scenery models' — trees, doodads, skyboxes.
    id: "experimentalSharpWorldTextures", label: "Чёткие текстуры мира", group: "Эффекты", kind: "boolean",
    fallback: false,
    hint: "Текстуры земли, зданий, деревьев, предметов обстановки и неба, увеличенные нейросетью вдвое и сжатые для видеокарты: видеопамяти столько же, сколько у обычных. Нужен набор, собранный на сервере.",
  },
  {
    // 04.11 (7.62): the refined copies of world doodads and creatures (RefinedModels.ts, tools/model-refine.mjs).
    id: "experimentalRefinedModels", label: "Сглаженные модели", group: "Эффекты", kind: "boolean",
    fallback: false,
    hint: "Предметы обстановки и существа с более круглыми контурами и мягкой тенью в складках, скалы с настоящим рельефом. Посчитано заранее на сервере: геометрия та же, анимации те же, кадр почти не дороже. Применится после перезагрузки страницы.",
  },
  {
    // Cinematic leaves of "Enhanced graphics" («Улучшенная графика») (CinematicPost.ts). The four post-process ones
    // share the glow chain's capture and cost a full-screen pass or more, so they are off until the preset
    // or the player turns them on; the two material ones are free and follow the water/wind leaves.
    id: "experimentalCinematicGrade", label: "Кинематографичная цветокоррекция", group: "Эффекты", kind: "boolean", fallback: false,
    hint: "Плёночная кривая, тёплые блики и прохладные тени по цветам зоны и времени суток: золотой закат, холодная ночь. Лёгкая виньетка и привыкание глаз при входе в помещение.",
  },
  {
    // One multiplier over the cinematic leaves above and below (CinematicPost `setStrength`): grade,
    // bloom and sun glare, aerial scattering and the sun shafts together. 100 is the tuned look;
    // it reads nothing while those leaves are off, and lighting quality 0 turns them all off.
    id: "cinematicStrength", label: "Сила кинематографичных эффектов, %", group: "Эффекты", kind: "number", fallback: 100,
    min: 0, max: 150, step: 5,
    hint: "Одним движением усиливает или ослабляет цветокоррекцию, свечение и солнце, дымку и солнечные лучи. 0 — эффекты нейтральны, 100 — настроенный вид, 150 — максимум.",
  },
  {
    id: "experimentalCinematicBloom", label: "Мягкое свечение и солнце", group: "Эффекты", kind: "boolean", fallback: false,
    hint: "Яркие места мягко светятся, в небе появляется солнечный диск с ореолом, который перекрывают деревья и здания.",
  },
  {
    id: "experimentalSunScattering", label: "Рассеяние света в воздухе", group: "Эффекты", kind: "boolean", fallback: false,
    hint: "Воздух между вами и далёкими предметами светлеет, а в сторону низкого солнца дымка окрашивается его светом.",
  },
  {
    id: "experimentalAmbientOcclusion", label: "Контактные тени (SSAO)", group: "Эффекты", kind: "boolean", fallback: false,
    hint: "Затеняет углы, щели и землю у стен, деревьев и персонажей. Считается в половинном разрешении и отключается, когда автокачество снижает масштаб ниже 70%.",
  },
  {
    id: "experimentalLowSunRimLight", label: "Контровой свет низкого солнца", group: "Эффекты", kind: "boolean", fallback: true,
    hint: "На закате и рассвете края персонажей, листвы и статуй подсвечиваются тёплым светом. Требует качества освещения 1 или 2.",
  },
  {
    id: "experimentalWaterSunGlitter", label: "Солнечная дорожка на воде", group: "Эффекты", kind: "boolean", fallback: true,
    hint: "Низкое солнце рассыпается по волнам дорожкой искрящихся бликов.",
  },
  {
    id: "experimentalWaterSkyReflection", label: "Отражение неба в воде", group: "Эффекты", kind: "boolean", fallback: true,
    hint: "Вода отражает небо текущей зоны и времени суток: на закате золотится, ночью темнеет до синевы. Требует качества освещения 1 или 2.",
  },
  {
    id: "experimentalSceneryShadows", label: "Тени от деревьев и зданий", group: "Эффекты", kind: "boolean", fallback: false,
    hint: "Деревья, здания городов и крупные предметы отбрасывают солнечные тени до дальнего плана; вдали тени плавно исчезают. Требует качества освещения 1, 2 или 3 (сравнение) и добавляет работы видеокарте.",
  },
  {
    // The original client's «Детализация ландшафта» (environment detail) (`environmentDetail`, 0.5–1.5 in steps of a
    // quarter, VideoOptionsPanels.lua), in percent: a multiplier on how far M2 scenery is drawn,
    // each model to a distance scaled by its own size (WorldRenderer3D `environmentSceneryRange`).
    id: "objectDistance", label: "Дальность прорисовки объектов, %", group: "Графика", kind: "number", fallback: 100,
    // 22.10 (7.39): 175 and 200 are the far view's step past the stock slider (SceneryReach.ts).
    min: 50, max: 200, step: 25,
    hint: "Как далеко видны деревья, кусты и другие объекты окружения; большие видны дальше мелких. 100 — дерево до 600 ярдов, 150 — до 750, 200 — до 1000 (дороже: больше объектов в кадре). Меньше — быстрее.",
  },
  {
    // 11.11 (6.15): the original client's «Плотность частиц» (particle density) (`particleDensity`, registered with
    // default "1.0", its callback 0x0078d860 accepting 0.1–1.0; the stock slider 0.1–1.0 in steps of 0.1,
    // VideoOptionsPanels.lua), in percent: every emitter's emission rate × it (EmitNewParticles 0x0097d8c0,
    // Particles.ts `setParticleDensity`).
    id: "particleDensity", label: "Плотность частиц, %", group: "Графика", kind: "number", fallback: 100,
    min: 10, max: 100, step: 10,
    hint: "Сколько частиц выпускают эффекты заклинаний и окружения: 100 — как задумано, меньше — реже и быстрее.",
  },
  {
    // The original client's own «Ground Clutter Radius»: ground cover gets a ceiling of its own
    // rather than a share of the doodad range, which is what the reference client does and says
    // why — "grass stops between 70 and 140 yards in the original client while doodads run to the
    // horizon" (`wowee/include/rendering/m2_renderer.hpp:566-575`). The default sits below that
    // range deliberately. The web camera has less distance fog than the reference, so 80 yards and
    // the renderer's soft outer band keep the field from visibly appearing in front of the player.
    // Zero still turns the field off outright.
    id: "grassRadius", label: "Дальность травы", group: "Графика", kind: "number", fallback: 80,
    min: 0, max: 180, step: 10,
    hint: "В ярдах. Трава и кустики рисуются только внутри этого круга; 0 — не рисовать вовсе.",
  },
  {
    // The density unit, which nothing offline settles: `GroundEffectTexture.Density` is either
    // doodads per 4.17-yard detail cell or per 33.3-yard chunk, and the two differ by 64 times.
    // The whole argument is on `ScatterOptions.perCell` in GroundCover.ts; thirty seconds in
    // Elwynn settles it, which is why the other reading is a switch and not a deleted branch.
    id: "grassDense", label: "Густая трава", group: "Графика", kind: "boolean", fallback: true,
    hint: "Плотность из таблицы — на клетку 4,17 ярда. Выключить: та же плотность на чанк, в 64 раза реже.",
  },
  {
    // Multiplier over the authored per-cell density: 1 is what the table says, 2 doubles every
    // clump. Positions stay a pure function of cell and index, so moving the slider thickens the
    // same meadow instead of reshuffling it; the field budget scales with it.
    id: "grassDensity", label: "Густота травы", group: "Графика", kind: "number", fallback: 2,
    min: 1, max: 4, step: 1, labels: ["Как в игре", "×2", "×3", "×4"], // 26.10
    hint: "Во сколько раз гуще авторской плотности: «Как в игре» — как в таблице клиента, ×4 — луг стеной (и тяжелее).",
  },
  {
    // 5.14: the original client's `cameraDistanceMaxFactor` (`InterfaceOptionsPanels.lua:1440`, a
    // multiplier 1–2 in tenths) over its `cameraDistanceMax` of 15 yards, in percent so the whole-number
    // model keeps the tenths: 100 is 15 yards, 200 is 30. Replaces the yard ceiling `cameraMaxDistance`
    // (15–55), which `parseSettings` migrates.
    id: "cameraDistancePercent", label: "Максимальная дистанция камеры, %", group: "Игра", kind: "number", fallback: 100,
    min: 100, max: 200, step: 10,
    hint: "Как далеко колесо отпускает камеру: 100 — 15 ярдов, как в оригинале, 200 — 30 ярдов.",
  },
  {
    // 5.14: the client's cameraSmoothStyle (InterfaceOptionsCameraPanelStyleDropDown): 0 never, 1
    // horizontal while moving, 2 always, 4 while moving (the default).
    id: "cameraSmoothStyle", label: "Выравнивание камеры", group: "Игра", kind: "number", fallback: 4,
    min: 0, max: 4, step: 1,
    hint: "0 — никогда, 1 — по горизонтали при движении, 2 — всегда, 4 — только при движении (как в оригинале).",
  },
  {
    // 5.14: cameraYawSmoothSpeed, degrees a second (slider 90–270 by 10); the pitch follows at a
    // quarter of it, as the stock slider's own SetCVar("cameraPitchSmoothSpeed", value/4) has it.
    id: "cameraYawSmoothSpeed", label: "Скорость выравнивания камеры", group: "Игра", kind: "number", fallback: 180,
    min: 90, max: 270, step: 10,
    hint: "Градусов в секунду, с которыми камера возвращается за спину персонажа.",
  },
  {
    // 5.14: mouseSpeed (0.5–1.5 by 0.05) in percent.
    id: "mouseSpeedPercent", label: "Чувствительность мыши, %", group: "Игра", kind: "number", fallback: 100,
    min: 50, max: 150, step: 5,
    hint: "Насколько быстро мышь поворачивает камеру и персонажа.",
  },
  {
    // 5.14: cameraYawMoveSpeed, degrees (slider 90–270 by 10); the pitch at half of it, as the stock
    // slider's SetCVar("cameraPitchMoveSpeed", value/2) has it. 180 is this client's 0.2° a pixel.
    id: "mouseLookSpeed", label: "Скорость обзора мышью", group: "Игра", kind: "number", fallback: 180,
    min: 90, max: 270, step: 10,
    hint: "Скорость поворота камеры при обзоре мышью.",
  },
  {
    id: "mouseInvertPitch", label: "Инвертировать мышь", group: "Игра", kind: "boolean", fallback: false,
    hint: "Движение мыши вверх наклоняет камеру вниз.",
  },
  {
    // 5.14: deselectOnClick (the stock Controls panel's «Фиксация на цели» (target lock) is its inverse, iop.xml).
    id: "deselectOnClick", label: "Снимать цель щелчком по земле", group: "Игра", kind: "boolean", fallback: true,
    hint: "Выключено — щелчок по пустому месту цель не снимает; снять её можно клавишей Esc.",
  },
  {
    // L8 5.14: the client's cameraWaterCollision (the stock Camera panel's WATER_COLLISION, default "1" as Wow.exe
    // registers it at 0x005fe029): the boom stops at the water's surface (game/CameraWater.ts).
    id: "cameraWaterCollision", label: "Камера над и под водой", group: "Игра", kind: "boolean", fallback: true,
    hint: "Камера остаётся над водой, пока персонаж на поверхности, и под водой, когда он ныряет.",
  },
  {
    // 5.14 (11.11): the stock Camera panel's FOLLOW_TERRAIN — cameraTerrainTilt, default "0" (0x005fd910):
    // game/CameraTerrainTilt.ts.
    id: "cameraTerrainTilt", label: "Следование рельефу", group: "Игра", kind: "boolean", fallback: false,
    hint: "Камера наклоняется вслед за склоном перед персонажем: вниз под гору, вверх в гору.",
  },
  {
    // 5.14 (11.11): HEAD_BOB — cameraBobbing, default "0": game/CameraBob.ts (first person only).
    id: "cameraBobbing", label: "Покачивание камеры", group: "Игра", kind: "boolean", fallback: false,
    hint: "От первого лица камера покачивается в такт шагам.",
  },
  {
    // 5.14 (11.11): SMART_PIVOT — cameraPivot, default "1": game/CameraPivot.ts.
    id: "cameraPivot", label: "Умный поворот", group: "Игра", kind: "boolean", fallback: true,
    hint: "Когда камера упёрлась в землю или стену, движение мыши вверх поворачивает взгляд на месте, а не опускает камеру.",
  },
  {
    id: "showFps", label: "Показывать FPS", group: "Интерфейс", kind: "boolean", fallback: false,
    hint: "Счётчик сверху: средний FPS, среднее и максимальное время кадра за последние 120 кадров. Горячую клавишу можно изменить в управлении.",
  },
  {
    id: "uiScale", label: "Масштаб интерфейса, %", group: "Интерфейс", kind: "number", fallback: 100,
    min: 75, max: 125, step: 5,
    hint: "Меняет размер HUD и игровых окон, не снижая разрешение мира.",
  },
  {
    // L7 4.16b: the stock multi-bars' pages 6, 5, 3 and 4 (1-based slots below); 3.32: shown or not
    // is the character's toggles byte on the server, shared with the stock interface.
    id: "actionBarBottomLeft", label: "Нижняя левая панель команд", group: "Интерфейс", kind: "boolean", fallback: false,
    hint: "Слоты 61-72 из тех 144, что держит сервер, — те же, что у стоковой панели. Клавиши для них назначаются в окне привязок.",
  },
  {
    id: "actionBarBottomRight", label: "Нижняя правая панель команд", group: "Интерфейс", kind: "boolean", fallback: false,
    hint: "Слоты 49-60.",
  },
  {
    id: "actionBarRight", label: "Правая панель команд", group: "Интерфейс", kind: "boolean", fallback: false,
    hint: "Слоты 25-36.",
  },
  {
    id: "actionBarRight2", label: "Вторая правая панель команд", group: "Интерфейс", kind: "boolean", fallback: false,
    hint: "Слоты 37-48.",
  },
  {
    // L7 4.16b: the record of the one-time move of the native rows to the stock pages
    // (ui/ActionBarAccountSync.ts) — the character's GUID counter × 16 plus a bit per talent group,
    // so a value carried over by the browser mirror from another character does not count. Drawn nowhere.
    id: "actionBarStockLayout", label: "Перенос дополнительных панелей (служебное)", group: "Интерфейс",
    kind: "number", fallback: 0, min: 0, max: Number.MAX_SAFE_INTEGER, ownWindow: true,
  },
  {
    id: "minimapRotate", label: "Поворачивать миникарту", group: "Интерфейс", kind: "boolean", fallback: false,
  },
  {
    id: "notices", label: "Показывать отказы сервера", group: "Интерфейс", kind: "boolean", fallback: true,
    hint: "«Вне зоны действия», «нет места» и прочее — посреди экрана.",
  },
  {
    // The original client's `ShowAllSpellRanksCheckBox`, inverted so that the default is the tidy
    // book: on by default because the server has already thrown away the lower ranks of everything
    // that is not stackable, and what it leaves behind is where the pile comes from — a mage's
    // book holds 351 spells on this dataset and 132 of them are the top of their chain.
    // Blizzard hides this switch for warriors and rogues, and the numbers say why: their spells
    // cost rage and energy, `SpellInfo::IsStackableWithRanks` returns false for those, and the
    // server sends one rank of each already.
    id: "spellbookHideLowerRanks", label: "Только высшие ранги", group: "Интерфейс", kind: "boolean",
    fallback: true, ownWindow: true,
    hint: "Книга показывает только старший ранг каждого заклинания. Галочка — в шапке книги.",
  },
  {
    // The stock «Использовать менеджер экипировки» (use the equipment manager) (InterfaceOptionsPanels.xml's Features
    // panel, CVar equipmentManager): PaperDollFrame shows GearManagerToggleButton while it is on
    // (GearManagerDialog_OnEvent VARIABLES_LOADED). Off as the client ships it; drawn by the stock
    // Interface Options, which is the only thing that reads it, and persisted here so it survives a reload.
    id: "equipmentManager", label: "Менеджер экипировки", group: "Интерфейс", kind: "boolean",
    fallback: false, ownWindow: true,
    hint: "Кнопка наборов экипировки в окне персонажа. Галочка — в настройках оригинального интерфейса.",
  },
  {
    id: "volumeMaster", label: "Общая громкость, %", group: "Звук", kind: "number", fallback: 70,
    min: 0, max: 100, step: 5,
    hint: "Ноль — тишина, а не пауза: звуки идут своим чередом, их просто не слышно.",
  },
  {
    id: "volumeEffects", label: "Звуки мира, %", group: "Звук", kind: "number", fallback: 100,
    min: 0, max: 100, step: 5,
    hint: "То, что звучит из точки в мире: заклинания, двери, существа. Слышно с той стороны, где оно стоит.",
  },
  {
    id: "volumeMusic", label: "Музыка, %", group: "Звук", kind: "number", fallback: 60,
    min: 0, max: 100, step: 5,
    hint: "Тема зоны и то, что сервер ставит вместо неё.",
  },
  {
    // The client's own Sound_AmbienceVolume (AudioOptionsPanels.lua), 0.6 there too. The ambience
    // channel followed the music slider before this row existed; the stock audio panel has both.
    id: "volumeAmbience", label: "Звуки окружения, %", group: "Звук", kind: "number", fallback: 60,
    min: 0, max: 100, step: 5,
    hint: "Фон зоны: ветер, вода, шум города.",
  },
  {
    // The four switches of the stock audio panel (Sound_EnableAllSound, _EnableSFX, _EnableMusic,
    // _EnableAmbience): off silences the channel and keeps its slider where it was, as the client does.
    id: "soundEnabled", label: "Включить звук", group: "Звук", kind: "boolean", fallback: true,
    hint: "Выключено — тишина во всём: мир, музыка, окружение и интерфейс.",
  },
  {
    id: "soundEffectsEnabled", label: "Звуки мира", group: "Звук", kind: "boolean", fallback: true,
    hint: "Заклинания, шаги, существа. Громкость остаётся на своём ползунке.",
  },
  {
    id: "musicEnabled", label: "Музыка", group: "Звук", kind: "boolean", fallback: true,
  },
  {
    id: "ambienceEnabled", label: "Звуки окружения", group: "Звук", kind: "boolean", fallback: true,
  },
  {
    id: "autoLoot", label: "Автоподбор добычи", group: "Игра", kind: "boolean", fallback: false,
    hint: "Сразу забирать всё доступное при открытии добычи. Предметы на розыгрыше и закрытые остаются.",
  },
  {
    // The client's lootUnderMouse (LootFrame.lua:168), off by default as InterfaceOptionsFrame.lua:322 has it.
    id: "lootUnderMouse", label: "Добыча под курсором", group: "Игра", kind: "boolean", fallback: false,
    // Only stock LootFrame reads it; the native fallback panel (ui/Npc.ts) keeps its own place.
    hint: "Оригинальное окно добычи открывается там, где стоит указатель мыши, а не у левого края экрана. Запасное окно клиента остаётся на своём месте.",
  },
  {
    // The client's stopAutoAttackOnTargetChange (registered at 0x51dc1c with "0"; the stock Combat
    // panel's STOP_AUTO_ATTACK). Off: a fight follows the selection to the next attackable unit.
    id: "stopAutoAttackOnTargetChange", label: "Прекращать автоатаку при смене цели", group: "Игра", kind: "boolean",
    fallback: false,
    hint: "Выключено — как в оригинале по умолчанию: удары переходят на новую цель, если её можно атаковать.",
  },
  {
    // L18 5.05: the client's autoRangedCombat (registered at 0x0051dbd3 with "1"; the stock Combat panel's
    // AUTO_RANGED_COMBAT_TEXT). On: an attack is the controller of world/AutoRangedCombat.ts — the swing in
    // melee reach, the book's Auto Shot out of it. No effect without such a spell (a wand's Shoot has none).
    id: "autoRangedCombat", label: "Ближний/дальний бой", group: "Игра", kind: "boolean", fallback: true,
    hint: "Включено — как в оригинале: в упор персонаж бьёт оружием, дальше стреляет «Автоматической стрельбой», если цель впереди и персонаж стоит. Для охотников.",
  },
  {
    // 5.05 (11.11): the client's autoDismount (registered at 0x0051da52 with "1", pointer 0x00bd08fc; the stock
    // options' «Автоматически спешиваться» (dismount automatically)). 0x0071b0c0 reads it before a mounted cast
    // dismounts (world/MountedCastRule.ts).
    id: "autoDismount", label: "Автоматически спешиваться", group: "Игра", kind: "boolean", fallback: true,
    hint: "Включено — как в оригинале: заклинание верхом сначала снимает с коня. Выключено — заклинание верхом отклоняется.",
  },
  {
    // 5.05 (11.11): the client's autoDismountFlying (registered at 0x0051da77 with "0", pointer 0x00bd0900): the same
    // dismount in flight. Off, a cast on a flying mount in the air is refused (NOT_MOUNTED) instead of dropping the rider.
    id: "autoDismountFlying", label: "Спешиваться в полёте", group: "Игра", kind: "boolean", fallback: false,
    hint: "Выключено — как в оригинале по умолчанию: заклинание на летающем коне в воздухе отклоняется, персонаж не падает.",
  },
  {
    // 5.05 (15.11): the client's autoStand (registered in 0x0051d9b0 with "1" and the account flag 0x10, pointer
    // 0x00bd08f8): 0x0071b090 reads it before a seated cast stands the character up (world/CastPreflightRule.ts).
    id: "autoStand", label: "Автоматически вставать", group: "Игра", kind: "boolean", fallback: true,
    hint: "Включено — как в оригинале: заклинание сидя сначала поднимает персонажа. Выключено — заклинание сидя отклоняется («Нужно встать»).",
  },
  {
    // DEC-A 3.11: the client's assistAttack (registered beside autoRangedCombat with "0": default string
    // 0x009e14a0, pointer 0x00bd0918; the stock Combat panel's ASSIST_ATTACK). On: AssistUnit (Wow.exe
    // 0x00525eb0) attacks the unit it selected (0x006e4950) — native ASSISTTARGET and the stock /assist.
    id: "assistAttack", label: "Автоматическая помощь", group: "Игра", kind: "boolean", fallback: false,
    hint: "Включено — после «Помочь цели» (клавиша или /помочь) персонаж сразу атакует выбранную так цель. Выключено — как в оригинале по умолчанию: цель только выбирается.",
  },
  {
    // The client's blockTrades (the stock Controls panel's BLOCK_TRADES). On, a trade offered by
    // another player is refused at once (CMSG_BUSY_TRADE, Wow.exe 0x5873e0) — 5.25.
    id: "blockTrades", label: "Отклонять предложения об обмене", group: "Игра", kind: "boolean", fallback: false,
    hint: "Предложение обмена от другого игрока сразу отклоняется, а в чат пишется, кто его прислал.",
  },
  {
    id: "chatLogHeight", label: "Высота окна чата", group: "Чат", kind: "number", fallback: 190,
    min: 90, max: 420, step: 10, hint: "В пикселях. От неё считается всё, что стоит на нижнем краю.",
  },
  {
    id: "chatTimestamps", label: "Время у строк чата", group: "Чат", kind: "boolean", fallback: false,
  },
  {
    id: "combatDealt", label: "Бой: нанесённый урон", group: "Чат", kind: "boolean", fallback: true,
    hint: "Строки урона, который нанесли вы.",
  },
  {
    id: "combatTaken", label: "Бой: полученный урон", group: "Чат", kind: "boolean", fallback: true,
    hint: "Строки урона, который получили вы.",
  },
  {
    id: "combatCrit", label: "Бой: криты", group: "Чат", kind: "boolean", fallback: true,
  },
  {
    id: "combatAvoided", label: "Бой: промахи и уклонения", group: "Чат", kind: "boolean", fallback: true,
  },
  {
    id: "combatOther", label: "Бой: прочее", group: "Чат", kind: "boolean", fallback: true,
    hint: "Награды, чужие бои и всё остальное.",
  },
];

export type SettingValues = Record<string, boolean | number>;

export function settingDefinition(id: string): SettingDefinition | undefined {
  return SETTING_DEFINITIONS.find((definition) => definition.id === id);
}

/** Search the words players can see, rather than exposing the internal setting id as UI copy. */
export function settingMatchesQuery(definition: SettingDefinition, query: string): boolean {
  const needle = query.trim().toLocaleLowerCase("ru-RU");
  if (!needle) return true;
  return `${definition.label} ${definition.hint ?? ""}`.toLocaleLowerCase("ru-RU").includes(needle);
}

export function defaultSettings(): SettingValues {
  const values: SettingValues = {};
  for (const definition of SETTING_DEFINITIONS) values[definition.id] = definition.fallback;
  return values;
}

/**
 * 4.16 (11.11): service records "Reset settings" («Сбросить настройки») keeps — they are not the player's options.
 * Without this the reset erased the one-time move's mark (`actionBarStockLayout`), and another browser repeated
 * the move into slots the player had emptied since.
 */
const KEPT_ON_RESET: readonly string[] = Object.freeze(["actionBarStockLayout"]);

/** The defaults, with the service records of `current` kept. */
export function resetSettingValues(current: SettingValues): SettingValues {
  const values = defaultSettings();
  for (const id of KEPT_ON_RESET) {
    const kept = current[id];
    if (kept !== undefined) values[id] = kept;
  }
  return values;
}

/** Clamps a number into its declared range and keeps a boolean a boolean. */
export function coerceSetting(definition: SettingDefinition, value: unknown): boolean | number {
  if (definition.kind === "boolean") return value === true;
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number)) return definition.fallback;
  const min = definition.min ?? Number.NEGATIVE_INFINITY;
  const max = definition.max ?? Number.POSITIVE_INFINITY;
  return Math.min(max, Math.max(min, Math.round(number)));
}

export function settingBoolean(values: SettingValues, id: string): boolean {
  const value = values[id];
  return typeof value === "boolean" ? value : settingDefinition(id)?.fallback === true;
}

export function settingNumber(values: SettingValues, id: string): number {
  const value = values[id];
  const definition = settingDefinition(id);
  if (typeof value === "number") return value;
  return typeof definition?.fallback === "number" ? definition.fallback : 0;
}

/**
 * Reads a stored blob.
 *
 * Anything unrecognised is dropped rather than kept: the slot is shared with whatever version of
 * this client wrote it last, and a setting that no longer exists must not survive as a value
 * nothing clamps.
 */
export function parseSettings(text: string): SettingValues | undefined {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const values = defaultSettings();
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    const definition = settingDefinition(id);
    if (definition) values[id] = coerceSetting(definition, value);
  }
  migrateCameraDistance(raw as Record<string, unknown>, values);
  migrateEnhancedPreset(raw as Record<string, unknown>, values);
  return values;
}

/** 5.14: the client's `cameraDistanceMax` ("15.0", 0x5fe191), which `cameraDistanceMaxFactor` ("1.0") multiplies. */
export const CAMERA_DISTANCE_MAX_BASE = 15;

/**
 * 5.14: how far the wheel lets the camera out, in yards: 15 × factor, as the original's. The extended
 * 55-yard zoom this client had is gone (owner, 12.10: the camera keeps to the original); a saved
 * `cameraExtendedZoom` is an unknown key now and is dropped on parse.
 */
export function cameraCeilingYards(values: SettingValues): number {
  return CAMERA_DISTANCE_MAX_BASE * settingNumber(values, "cameraDistancePercent") / 100;
}

/**
 * 5.14: a blob written before the camera ceiling became the original's factor carries
 * `cameraMaxDistance` in yards (15–55); it becomes the factor that covers it — yards / 15, to the
 * tenth, inside 1–2, so anything past 30 yards becomes the original's own farthest, 30.
 */
function migrateCameraDistance(raw: Record<string, unknown>, values: SettingValues): void {
  const yards = Number(raw.cameraMaxDistance);
  if (!Number.isFinite(yards) || raw.cameraDistancePercent !== undefined) return;
  const percent = settingDefinition("cameraDistancePercent");
  if (percent) values.cameraDistancePercent = coerceSetting(percent, Math.round(yards / 15 * 10) * 10);
}

/** Only what differs from the defaults, so the blob does not grow with every option added. */
export function serialiseSettings(values: SettingValues): string {
  const changed: SettingValues = {};
  for (const definition of SETTING_DEFINITIONS) {
    const value = values[definition.id];
    if (value !== undefined && value !== definition.fallback) changed[definition.id] = value;
  }
  // 25.10: a blob on the enhanced profile records the preset revision it has, so a later opt-out is not
  // undone. Not a setting: parse reads it from the blob alone (ui/EnhancedPresetRevision.ts).
  if (readsAsEnhancedProfile(changed)) changed[ENHANCED_PRESET_REVISION_SETTING] = ENHANCED_PRESET_REVISION;
  return JSON.stringify(changed);
}
