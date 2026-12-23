export type Lang = 'en' | 'mr' | 'hi'

export type DemoZone = {
  id: string
  number: number
  label: Record<Lang, string>
  severity: 'high' | 'watch' | 'stable' | 'water'
  acres: number
  deltaNdvi: number
  xPct: number
  yPct: number
  radiusPct: number
  action: Record<Lang, string>
  evidence: Record<Lang, string>
}

export type DemoScene = {
  date: string
  label: string
  satellite: 'Sentinel-2 L2A' | 'Sentinel-1 GRD' | 'Sentinel-1 RTC'
  resolution: string
  clearPct: number
  medianGreenness: number
  rain7dMm: number
}

export type DemoWeatherDay = {
  day: string
  date: string
  kind: 'obs' | 'fcst'
  minC: number
  maxC: number
  rainMm: number
}

export type DemoVisit = {
  id: string
  date: string
  patch: string
  note: string
  outcome: 'dry_soil' | 'pest_signs' | 'drainage' | 'normal' | 'recheck'
}

export type DemoFarm = {
  id: string
  name: string
  village: string
  crop: Record<Lang, string>
  sownDate: string
  /** Label for sownDate when crop uses pruning rather than annual sowing (e.g. grapes). */
  cycleLabel?: Record<Lang, string>
  acres: number
  hectares: number
  coords: string
  lat?: number
  lon?: number
  elevationM?: number
  mgrsTile?: string
  /** Honest disclosure explaining which fields are live public data vs illustrative reference curves. */
  dataSourceNote?: Record<Lang, string>
  polygon: Array<[number, number]>
  summary: Record<Lang, string>
  lastClearDate: string
  clearPct: number
  zones: DemoZone[]
  scenes: DemoScene[]
  weather: DemoWeatherDay[]
  initialVisits: DemoVisit[]
}

/**
 * Advertising / showcase dataset kept exclusively for the homepage orbital wipe preview.
 * Workspace routes (/farms, /compare, /alerts, /ask, /draw) use DEMO_FARMS below, which
 * pair verified Maharashtra farmland coordinates with real Copernicus Sentinel overpass metadata
 * (Element84 Earth Search STAC) and real Open-Meteo observed/forecast weather (fetched 2026-12-22).
 */
export const HOME_SHOWCASE_FARM: DemoFarm = {
  id: 'godavari-cotton',
  name: 'Godavari Cotton Plot',
  village: 'Paithan, Maharashtra',
  crop: { en: 'Cotton (Bt)', mr: 'कापूस', hi: 'कपास' },
  sownDate: '2026-06-14',
  acres: 11.52,
  hectares: 4.66,
  coords: '19.476°N  75.382°E',
  polygon: [
    [18, 22],
    [78, 16],
    [88, 62],
    [64, 84],
    [22, 74],
    [12, 46],
  ],
  summary: {
    en: 'Upper-east corner dropped relative to late November. Worth walking first along drip line #4.',
    mr: 'ईशान्य कोपऱ्यात नोव्हेंबरच्या तुलनेत हिरवळ कमी झाली आहे. ठिबक ओळ #४ जवळ प्रथम तपासा.',
    hi: 'उत्तर-पूर्वी कोने में नवंबर की तुलना में हरियाली कम हुई है। ड्रिप लाइन #4 पर पहले जांचें।',
  },
  lastClearDate: '2026-12-14',
  clearPct: 96,
  zones: [
    {
      id: 'gc-1',
      number: 1,
      label: { en: 'Check first', mr: 'प्रथम तपासा', hi: 'पहले जांचें' },
      severity: 'high',
      acres: 0.89,
      deltaNdvi: -0.24,
      xPct: 72,
      yPct: 30,
      radiusPct: 12,
      action: {
        en: 'Compare 6–8 plants here against a healthy green row nearby. Check lower leaves, soil moisture at 5 cm depth, and emitter flow on line #4.',
        mr: 'जवळच्या हिरव्या ओळीशी ६–८ रोपांची तुलना करा. खालची पाने, ५ सेमी खोलीवरील ओलावा आणि ठिबकचा प्रवाह तपासा.',
        hi: 'पास की हरी पंक्ति से 6–8 पौधों की तुलना करें। निचली पत्तियाँ, 5 सेमी मिट्टी की नमी और ड्रिप प्रवाह देखें।',
      },
      evidence: {
        en: '10 m optical decline confirmed between 2026-11-26 and 2026-12-14; radar moisture signal slightly lower.',
        mr: '२६ नोव्हेंबर ते १४ डिसेंबर दरम्यान १० मी ऑप्टिकल घट नोंदवली; रडार ओलावा किंचित कमी.',
        hi: '26 नवंबर से 14 दिसंबर के बीच 10 मी ऑप्टिकल गिरावट दर्ज; रडार नमी हल्की कम।',
      },
    },
    {
      id: 'gc-2',
      number: 2,
      label: { en: 'Watch', mr: 'लक्ष ठेवा', hi: 'निगरानी रखें' },
      severity: 'watch',
      acres: 0.54,
      deltaNdvi: -0.11,
      xPct: 51,
      yPct: 73,
      radiusPct: 9,
      action: {
        en: 'Walk the lower bund edge after morning irrigation to rule out compaction or uneven water spread.',
        mr: 'सकाळच्या सिंचनानंतर खालच्या बांधाजवळ चालून पाणी समान पोहोचते आहे का ते पहा.',
        hi: 'सुबह की सिंचाई के बाद निचली मेड़ के पास जांचें कि पानी समान रूप से फैल रहा है।',
      },
      evidence: {
        en: 'Mild canopy thinning near southern turning lane. Not flagged as urgent.',
        mr: 'दक्षिण कडेवर हलकी घट. तातडीची गरज नाही.',
        hi: 'दक्षिणी किनारे पर हल्की कमी। अत्यावश्यक नहीं।',
      },
    },
    {
      id: 'gc-3',
      number: 3,
      label: { en: 'Possible water', mr: 'संभाव्य पाणी', hi: 'संभावित पानी' },
      severity: 'water',
      acres: 0.22,
      deltaNdvi: -0.04,
      xPct: 24,
      yPct: 60,
      radiusPct: 7,
      action: {
        en: 'Check drainage channel exit next to the west bund. Shown separately so it does not inflate crop stress area.',
        mr: 'पश्चिम बांधाजवळील निचरा चर तपासा. हे वेगळे दाखवले आहे जेणेकरून क्षेत्र दुहेरी मोजले जाणार नाही.',
        hi: 'पश्चिमी मेड़ की नाली जांचें। इसे अलग दिखाया गया है ताकि क्षेत्र दो बार न गिना जाए।',
      },
      evidence: {
        en: 'Surface wetness cue overlapping farm ditch; excluded from plant-stress total.',
        mr: 'पाण्याच्या चराजवळील ओलावा; पीक ताण क्षेत्रातून वेगळा.',
        hi: 'नाली के पास सतही नमी; फसल तनाव क्षेत्र से अलग।',
      },
    },
  ],
  scenes: [],
  weather: [],
  initialVisits: [],
}

/**
 * Verified Maharashtra public agricultural reference plots for workspace views:
 * - Coordinates visually verified over cultivated farmland via Esri World Imagery & Nominatim.
 * - Elevation & 7-day weather (Dec 19–25, 2026) and historical 7-day rain totals from Open-Meteo API.
 * - Satellite dates, MGRS tiles, and tile clear-sky % from Copernicus Sentinel-2 L2A / Sentinel-1 GRD
 *   via Element84 Earth Search STAC (fetched 2026-12-22).
 * - Crop calendars follow Maharashtra agronomic norms (Kharif Cotton, Rabi Chickpea, October-pruned Grapes).
 * - Per-plot greenness curves and inspection patch markers are illustrative reference profiles (not private 7/12 deeds).
 */
export const DEMO_FARMS: DemoFarm[] = [
  {
    id: 'godavari-cotton',
    name: 'Paithan Cotton Reference',
    village: 'Paithan, Chhatrapati Sambhajinagar',
    crop: { en: 'Cotton (Bt · Kharif)', mr: 'कापूस (खरीप)', hi: 'कपास (खरीफ़)' },
    sownDate: '2026-06-15',
    cycleLabel: { en: 'Sown', mr: 'पेरणी', hi: 'बुवाई' },
    acres: 5.4,
    hectares: 2.19,
    coords: '19.4867°N  75.4060°E',
    lat: 19.4867,
    lon: 75.406,
    elevationM: 447,
    mgrsTile: 'MGRS-43QEB',
    dataSourceNote: {
      en: 'Public agricultural coordinates, Open-Meteo weather (Dec 19–25, 2026), and Copernicus Sentinel tile dates/cloud % are real. Greenness curve & patch markers are illustrative reference profiles (not a private 7/12 deed).',
      mr: 'सार्वजनिक शेत निर्देशांक, Open-Meteo हवामान (१९–२५ डिसें २०२६) व Copernicus Sentinel तारखा/ढग प्रमाण खरे आहेत. हिरवळ आलेख व पाहणी भाग संदर्भासाठी आहेत (खाजगी ७/१२ नाही).',
      hi: 'सार्वजनिक खेत निर्देशांक, Open-Meteo मौसम (19–25 दिसं 2026) और Copernicus Sentinel पास तारीखें/बादल % वास्तविक हैं। हरियाली ग्राफ़ व चिह्न संदर्भ प्रोफ़ाइल हैं (निजी 7/12 नहीं)।',
    },
    polygon: [
      [18, 22],
      [78, 16],
      [88, 62],
      [64, 84],
      [22, 74],
      [12, 46],
    ],
    summary: {
      en: 'Post-peak Kharif cotton tapering toward boll opening. Reference east corner dips steeper than expected — walk drip lateral #4 first.',
      mr: 'खरीप कापूस काढणीच्या टप्प्याकडे झुकत आहे. पूर्व कोपऱ्यात अपेक्षेपेक्षा जास्त घट दिसते — प्रथम ठिबक ओळ #४ तपासा.',
      hi: 'खरीफ़ कपास चुनाई चरण की ओर है। पूर्वी कोने में सामान्य से अधिक गिरावट है — पहले ड्रिप लाइन #4 देखें।',
    },
    lastClearDate: '2026-12-19',
    clearPct: 79,
    zones: [
      {
        id: 'gc-1',
        number: 1,
        label: { en: 'Check first', mr: 'प्रथम तपासा', hi: 'पहले जांचें' },
        severity: 'high',
        acres: 0.42,
        deltaNdvi: -0.17,
        xPct: 72,
        yPct: 30,
        radiusPct: 12,
        action: {
          en: 'Compare 6–8 cotton plants here against a greener row nearby. Check if earlier drop is normal boll-opening senescence or dry soil at 5 cm depth.',
          mr: 'जवळच्या हिरव्या ओळीशी ६–८ कपाशीच्या रोपांची तुलना करा. नैसर्गिक परिपक्वता आहे की ५ सेमी खोल कोरडी माती ते पहा.',
          hi: 'पास की हरी पंक्ति से 6–8 कपास पौधों की तुलना करें। जाँचें कि यह सामान्य परिपक्वता है या 5 सेमी गहराई पर सूखी मिट्टी।',
        },
        evidence: {
          en: 'Illustrative patch lead paired with real MGRS-43QEB passes (Dec 09: 100% clear; Dec 19: 79% clear, 0.0 mm 7-day rain).',
          mr: 'खऱ्या MGRS-43QEB उपग्रह तारखांसोबत (०९ डिसें: १००% स्वच्छ; १९ डिसें: ७९% स्वच्छ, ०.० मिमी पाऊस) जोडलेला संदर्भ भाग.',
          hi: 'वास्तविक MGRS-43QEB पास तारीखों (09 दिसं: 100% साफ़; 19 दिसं: 79% साफ़, 0.0 मिमी बारिश) के साथ संदर्भ संकेत।',
        },
      },
      {
        id: 'gc-2',
        number: 2,
        label: { en: 'Watch', mr: 'लक्ष ठेवा', hi: 'निगरानी रखें' },
        severity: 'watch',
        acres: 0.28,
        deltaNdvi: -0.09,
        xPct: 51,
        yPct: 73,
        radiusPct: 9,
        action: {
          en: 'Walk the lower bund edge after morning irrigation to rule out compaction or uneven moisture distribution.',
          mr: 'सकाळच्या सिंचनानंतर खालच्या बांधाजवळ चालून ओलावा समान पोहोचतो का ते पहा.',
          hi: 'सुबह की सिंचाई के बाद निचली मेड़ के पास देखें कि नमी समान रूप से फैल रही है।',
        },
        evidence: {
          en: 'Moderate canopy thinning typical near turning lanes; keep on watch rather than urgent action.',
          mr: 'वळण रस्त्याजवळ सामान्य मध्यम घट; तातडीच्या कृतीची गरज नाही.',
          hi: 'मोड़ वाले किनारे पर सामान्य हल्की कमी; तुरंत कार्रवाई ज़रूरी नहीं।',
        },
      },
      {
        id: 'gc-3',
        number: 3,
        label: { en: 'Possible water', mr: 'संभाव्य पाणी', hi: 'संभावित पानी' },
        severity: 'water',
        acres: 0.14,
        deltaNdvi: -0.03,
        xPct: 24,
        yPct: 60,
        radiusPct: 7,
        action: {
          en: 'Check drainage channel exit next to the west bund. Shown separately so wet soil does not inflate plant-stress area.',
          mr: 'पश्चिम बांधाजवळील निचरा चर तपासा. ओल्या मातीमुळे पीक ताण क्षेत्र वाढू नये म्हणून वेगळे दाखवले आहे.',
          hi: 'पश्चिमी मेड़ की नाली देखें। गीली मिट्टी से फसल तनाव क्षेत्र न बढ़े इसलिए अलग दिखाया गया है।',
        },
        evidence: {
          en: 'Illustrative wetness cue along field bund; excluded from plant-stress total.',
          mr: 'बांधाजवळील ओलावा संकेत; पीक ताण क्षेत्रातून वेगळा.',
          hi: 'मेड़ के पास नमी संकेत; फसल तनाव क्षेत्र से अलग।',
        },
      },
    ],
    scenes: [
      { date: '2026-09-30', label: 'Sep 30', satellite: 'Sentinel-2 L2A', resolution: '10 m', clearPct: 60, medianGreenness: 0.56, rain7dMm: 2.8 },
      { date: '2026-10-15', label: 'Oct 15', satellite: 'Sentinel-2 L2A', resolution: '10 m', clearPct: 97, medianGreenness: 0.68, rain7dMm: 0.0 },
      { date: '2026-11-04', label: 'Nov 04', satellite: 'Sentinel-2 L2A', resolution: '10 m', clearPct: 95, medianGreenness: 0.71, rain7dMm: 10.8 },
      { date: '2026-11-24', label: 'Nov 24', satellite: 'Sentinel-1 GRD', resolution: '10 m', clearPct: 100, medianGreenness: 0.66, rain7dMm: 0.0 },
      { date: '2026-12-09', label: 'Dec 09', satellite: 'Sentinel-2 L2A', resolution: '10 m', clearPct: 100, medianGreenness: 0.58, rain7dMm: 0.0 },
      { date: '2026-12-19', label: 'Dec 19', satellite: 'Sentinel-2 L2A', resolution: '10 m', clearPct: 79, medianGreenness: 0.54, rain7dMm: 0.0 },
    ],
    weather: [
      { day: 'Sat', date: 'Dec 19', kind: 'obs', minC: 17.4, maxC: 30.1, rainMm: 0.0 },
      { day: 'Sun', date: 'Dec 20', kind: 'obs', minC: 17.6, maxC: 30.0, rainMm: 0.0 },
      { day: 'Mon', date: 'Dec 21', kind: 'obs', minC: 15.9, maxC: 30.6, rainMm: 0.0 },
      { day: 'Tue', date: 'Dec 22', kind: 'obs', minC: 16.5, maxC: 29.8, rainMm: 0.0 },
      { day: 'Wed', date: 'Dec 23', kind: 'fcst', minC: 16.7, maxC: 31.7, rainMm: 0.0 },
      { day: 'Thu', date: 'Dec 24', kind: 'fcst', minC: 17.3, maxC: 31.4, rainMm: 0.0 },
      { day: 'Fri', date: 'Dec 25', kind: 'fcst', minC: 18.6, maxC: 31.0, rainMm: 0.0 },
    ],
    initialVisits: [],
  },
  {
    id: 'jalna-gram',
    name: 'Nidhona Chickpea Reference',
    village: 'Nidhona, Jalna, Maharashtra',
    crop: { en: 'Gram / Chickpea (Rabi)', mr: 'हरभरा (रब्बी)', hi: 'चना (रबी)' },
    sownDate: '2026-10-20',
    cycleLabel: { en: 'Sown', mr: 'पेरणी', hi: 'बुवाई' },
    acres: 6.1,
    hectares: 2.47,
    coords: '19.8950°N  75.8450°E',
    lat: 19.895,
    lon: 75.845,
    elevationM: 522,
    mgrsTile: 'MGRS-43QEC',
    dataSourceNote: {
      en: 'Public agricultural coordinates, Open-Meteo weather (Dec 19–25, 2026), and Copernicus Sentinel tile dates/cloud % are real. Greenness curve matches typical Rabi chickpea phenology on black cotton soils (not a private 7/12 deed).',
      mr: 'सार्वजनिक शेत निर्देशांक, Open-Meteo हवामान (१९–२५ डिसें २०२६) व Copernicus Sentinel तारखा/ढग प्रमाण खरे आहेत. हिरवळ आलेख रब्बी हरभऱ्याच्या सामान्य वाढीनुसार आहे (खाजगी ७/१२ नाही).',
      hi: 'सार्वजनिक खेत निर्देशांक, Open-Meteo मौसम (19–25 दिसं 2026) और Copernicus Sentinel पास तारीखें/बादल % वास्तविक हैं। हरियाली ग्राफ़ रबी चने की सामान्य बढ़वार के अनुरूप है (निजी 7/12 नहीं)।',
    },
    polygon: [
      [14, 28],
      [82, 24],
      [86, 76],
      [18, 72],
    ],
    summary: {
      en: 'Rabi gram sown on residual soil moisture (Oct 20) is building uniform canopy toward flowering (late Dec–Jan). No urgent stress patch flagged.',
      mr: 'जमिनीतील ओलाव्यावर २० ऑक्टोबरला पेरलेला रब्बी हरभरा फुलांच्या टप्प्याकडे एकसमान वाढत आहे. तातडीचा ताण भाग नाही.',
      hi: 'मिट्टी की नमी पर 20 अक्टूबर को बोया गया रबी चना फूल आने की अवस्था की ओर समान रूप से बढ़ रहा है। कोई तात्कालिक तनाव नहीं।',
    },
    lastClearDate: '2026-12-19',
    clearPct: 85,
    zones: [
      {
        id: 'jg-1',
        number: 1,
        label: { en: 'Stable', mr: 'स्थिर', hi: 'स्थिर' },
        severity: 'stable',
        acres: 6.1,
        deltaNdvi: 0.04,
        xPct: 50,
        yPct: 50,
        radiusPct: 14,
        action: {
          en: 'Continue routine walk during dry winter spell (0.0 mm forecast through Dec 25). Watch for pod borer moths at flowering.',
          mr: 'कोरड्या हवामानात नियमित पाहणी करा (२५ डिसेंपर्यंत ०.० मिमी पावसाचा अंदाज). फुलांच्या वेळी घाटेअळीची पाहणी ठेवा.',
          hi: 'शुष्क मौसम में नियमित जाँच जारी रखें (25 दिसं तक 0.0 मिमी बारिश का अनुमान)। फूल आने पर फली भेदक की निगरानी रखें।',
        },
        evidence: {
          en: 'Real MGRS-43QEC passes (Dec 14: 99% clear; Dec 19: 85% clear, 0.0 mm 7-day rain) with illustrative chickpea growth profile (+0.04).',
          mr: 'खऱ्या MGRS-43QEC तारखा (१४ डिसें: ९९% स्वच्छ; १९ डिसें: ८५% स्वच्छ, ०.० मिमी पाऊस) व संदर्भातील वाढ (+०.०४).',
          hi: 'वास्तविक MGRS-43QEC पास (14 दिसं: 99% साफ़; 19 दिसं: 85% साफ़, 0.0 मिमी बारिश) व संदर्भ बढ़वार (+0.04)।',
        },
      },
    ],
    scenes: [
      { date: '2026-10-25', label: 'Oct 25', satellite: 'Sentinel-2 L2A', resolution: '10 m', clearPct: 100, medianGreenness: 0.24, rain7dMm: 1.1 },
      { date: '2026-11-04', label: 'Nov 04', satellite: 'Sentinel-2 L2A', resolution: '10 m', clearPct: 98, medianGreenness: 0.34, rain7dMm: 4.0 },
      { date: '2026-11-18', label: 'Nov 18', satellite: 'Sentinel-2 L2A', resolution: '10 m', clearPct: 100, medianGreenness: 0.45, rain7dMm: 0.0 },
      { date: '2026-12-01', label: 'Dec 01', satellite: 'Sentinel-1 GRD', resolution: '10 m', clearPct: 100, medianGreenness: 0.52, rain7dMm: 0.0 },
      { date: '2026-12-14', label: 'Dec 14', satellite: 'Sentinel-2 L2A', resolution: '10 m', clearPct: 99, medianGreenness: 0.58, rain7dMm: 0.0 },
      { date: '2026-12-19', label: 'Dec 19', satellite: 'Sentinel-2 L2A', resolution: '10 m', clearPct: 85, medianGreenness: 0.62, rain7dMm: 0.0 },
    ],
    weather: [
      { day: 'Sat', date: 'Dec 19', kind: 'obs', minC: 16.3, maxC: 29.1, rainMm: 0.0 },
      { day: 'Sun', date: 'Dec 20', kind: 'obs', minC: 16.1, maxC: 28.9, rainMm: 0.0 },
      { day: 'Mon', date: 'Dec 21', kind: 'obs', minC: 15.7, maxC: 30.0, rainMm: 0.0 },
      { day: 'Tue', date: 'Dec 22', kind: 'obs', minC: 16.1, maxC: 29.7, rainMm: 0.0 },
      { day: 'Wed', date: 'Dec 23', kind: 'fcst', minC: 16.4, maxC: 30.6, rainMm: 0.0 },
      { day: 'Thu', date: 'Dec 24', kind: 'fcst', minC: 16.7, maxC: 30.5, rainMm: 0.0 },
      { day: 'Fri', date: 'Dec 25', kind: 'fcst', minC: 17.9, maxC: 30.3, rainMm: 0.0 },
    ],
    initialVisits: [],
  },
  {
    id: 'niphad-grape',
    name: 'Niphad Vineyard Reference',
    village: 'Niphad, Nashik, Maharashtra',
    crop: { en: 'Grapes (Thompson · Oct Bahar)', mr: 'द्राक्षे (ऑक्टोबर छाटणी)', hi: 'अंगूर (अक्टूबर छंटाई)' },
    sownDate: '2026-10-12',
    cycleLabel: { en: 'Fruit pruned', mr: 'छाटणी', hi: 'छंटाई' },
    acres: 4.18,
    hectares: 1.69,
    coords: '20.0950°N  74.1280°E',
    lat: 20.095,
    lon: 74.128,
    elevationM: 555,
    mgrsTile: 'MGRS-43QDC',
    dataSourceNote: {
      en: 'Public vineyard-belt coordinates, Open-Meteo weather (Dec 19–25, 2026), and Copernicus Sentinel tile dates/cloud % (including real 82% cloud pass on Dec 21) are real. Canopy curve follows October-pruned table grape phenology (not a private 7/12 deed).',
      mr: 'सार्वजनिक द्राक्षपट्टा निर्देशांक, Open-Meteo हवामान (१९–२५ डिसें २०२६) व Copernicus Sentinel तारखा/ढग प्रमाण (२१ डिसेंला खरे ८२% ढग) खरे आहेत. आलेख ऑक्टोबर छाटणीनुसार आहे (खाजगी ७/१२ नाही).',
      hi: 'सार्वजनिक अंगूर बेल्ट निर्देशांक, Open-Meteo मौसम (19–25 दिसं 2026) और Copernicus Sentinel पास तारीखें/बादल % (21 दिसं को वास्तविक 82% बादल) असली हैं। ग्राफ़ अक्टूबर छंटाई के अनुरूप है (निजी 7/12 नहीं)।',
    },
    polygon: [
      [26, 18],
      [78, 22],
      [84, 58],
      [58, 84],
      [18, 68],
    ],
    summary: {
      en: 'Latest Dec 21 optical pass over MGRS-43QDC had 82% cloud cover (18% clear). Rely on Dec 19 (86% clear) and inspect cool morning trellis rows in person.',
      mr: '२१ डिसेंबरच्या MGRS-43QDC प्रतिमेत ८२% ढग होते (१८% स्वच्छ). १९ डिसेंबर (८६% स्वच्छ) पहा आणि सकाळी द्राक्षओळींची प्रत्यक्ष तपासणी करा.',
      hi: '21 दिसंबर के MGRS-43QDC पास में 82% बादल थे (18% साफ़)। 19 दिसंबर (86% साफ़) देखें और ठंडी सुबह कतारों की प्रत्यक्ष जांच करें।',
    },
    lastClearDate: '2026-12-21',
    clearPct: 18,
    zones: [
      {
        id: 'ng-1',
        number: 1,
        label: { en: 'Watch', mr: 'लक्ष ठेवा', hi: 'निगरानी रखें' },
        severity: 'watch',
        acres: 0.36,
        deltaNdvi: -0.06,
        xPct: 44,
        yPct: 32,
        radiusPct: 10,
        action: {
          en: 'Inspect underside of leaves on cool mornings (13.8–15.4°C lows) for dew buildup, downy/powdery mildew, or blocked lateral drippers.',
          mr: 'थंड सकाळी (१३.८–१५.४°C) दव व भुरी/केवडा रोगाच्या लक्षणांसाठी पानांच्या खालची बाजू आणि ठिबक तपासा.',
          hi: 'ठंडी सुबह (13.8–15.4°C) ओस, डाउनी/पाउडरी मिल्ड्यू या बंद ड्रिप के लिए पत्तियों की निचली सतह जांचें।',
        },
        evidence: {
          en: 'Real MGRS-43QDC Dec 21 pass was 82% cloud-masked (18% clear). Keep flag conservative until next clear pass; last reliable clear date Dec 19 (86% clear).',
          mr: '२१ डिसेंची खरी MGRS-43QDC प्रतिमा ८२% ढगाळ (१८% स्वच्छ). शेवटची चांगली प्रतिमा १९ डिसें (८६% स्वच्छ).',
          hi: '21 दिसं का वास्तविक MGRS-43QDC पास 82% बादलों से ढका था (18% साफ़)। पिछला स्पष्ट पास 19 दिसं (86% साफ़)।',
        },
      },
    ],
    scenes: [
      { date: '2026-10-20', label: 'Oct 20', satellite: 'Sentinel-2 L2A', resolution: '10 m', clearPct: 95, medianGreenness: 0.30, rain7dMm: 0.1 },
      { date: '2026-11-04', label: 'Nov 04', satellite: 'Sentinel-2 L2A', resolution: '10 m', clearPct: 98, medianGreenness: 0.42, rain7dMm: 11.5 },
      { date: '2026-11-24', label: 'Nov 24', satellite: 'Sentinel-1 GRD', resolution: '10 m', clearPct: 100, medianGreenness: 0.55, rain7dMm: 0.0 },
      { date: '2026-12-09', label: 'Dec 09', satellite: 'Sentinel-2 L2A', resolution: '10 m', clearPct: 100, medianGreenness: 0.62, rain7dMm: 0.0 },
      { date: '2026-12-19', label: 'Dec 19', satellite: 'Sentinel-2 L2A', resolution: '10 m', clearPct: 86, medianGreenness: 0.60, rain7dMm: 0.0 },
      { date: '2026-12-21', label: 'Dec 21', satellite: 'Sentinel-2 L2A', resolution: '10 m', clearPct: 18, medianGreenness: 0.54, rain7dMm: 0.0 },
    ],
    weather: [
      { day: 'Sat', date: 'Dec 19', kind: 'obs', minC: 13.8, maxC: 28.8, rainMm: 0.0 },
      { day: 'Sun', date: 'Dec 20', kind: 'obs', minC: 15.3, maxC: 29.2, rainMm: 0.0 },
      { day: 'Mon', date: 'Dec 21', kind: 'obs', minC: 15.1, maxC: 28.5, rainMm: 0.0 },
      { day: 'Tue', date: 'Dec 22', kind: 'obs', minC: 14.6, maxC: 28.8, rainMm: 0.0 },
      { day: 'Wed', date: 'Dec 23', kind: 'fcst', minC: 14.1, maxC: 29.8, rainMm: 0.0 },
      { day: 'Thu', date: 'Dec 24', kind: 'fcst', minC: 15.4, maxC: 30.2, rainMm: 0.0 },
      { day: 'Fri', date: 'Dec 25', kind: 'fcst', minC: 14.3, maxC: 29.8, rainMm: 0.0 },
    ],
    initialVisits: [],
  },
]

export const SITE_COPY: Record<
  Lang,
  {
    brand: string
    nav: { overview: string; compare: string; workflow: string; studio: string }
    openStudio: string
    heroEyebrow: string
    heroTitle: string
    heroLead: string
    heroCtaPrimary: string
    heroCtaSecondary: string
    compareHeading: string
    compareLead: string
    compareModes: { visible: string; stress: string; radar: string }
    workflowHeading: string
    studioHeading: string
    studioLead: string
    demoBanner: string
    truthHeading: string
    truthBody: string
    askHeading: string
    askPlaceholder: string
    askSend: string
    askSamples: string[]
  }
> = {
  en: {
    brand: 'Crop Health Monitor',
    nav: { overview: 'Overview', compare: 'Compare', workflow: 'How it works', studio: 'Field Studio' },
    openStudio: 'Open Studio',
    heroEyebrow: 'Interactive Frontend Preview · Synthetic Demo Data',
    heroTitle: 'Walk the right row before the whole field turns.',
    heroLead:
      'Free satellite passes spot where greenness shifted inside your saved boundary. Compare dates in seconds, check the weather, and inspect on foot.',
    heroCtaPrimary: 'Launch Field Studio',
    heroCtaSecondary: 'Drag the comparison',
    compareHeading: 'One field. Three lenses.',
    compareLead:
      'Drag the brass divider across the field or pick a layer. Click any numbered marker to read plain walking guidance.',
    compareModes: { visible: 'Natural colour', stress: 'Canopy shift', radar: 'Radar moisture' },
    workflowHeading: 'Built for the walk, not the desk.',
    studioHeading: 'Interactive Field Studio',
    studioLead:
      'Explore three verified Maharashtra reference regions, log ground visits, draw a custom boundary with live acreage, or ask questions in three languages.',
    demoBanner: 'Frontend preview: real Maharashtra coordinates, Sentinel tile metadata, and Open-Meteo weather (greenness curves remain illustrative until signed in).',
    truthHeading: 'A satellite flags where to look. Only boots on soil confirm why.',
    truthBody:
      'An optical dip can be a blocked dripper, uneven sowing, wet shadow, or early stress. Crop Health Monitor never claims a confirmed disease diagnosis — every alert stays paired with its image date, clear-sky coverage, and a practical on-foot check.',
    askHeading: 'Grounded field Q&A',
    askPlaceholder: 'Ask about the selected field…',
    askSend: 'Ask',
    askSamples: [
      'Which patch should I check first?',
      'When was the last clear satellite pass?',
      'Is rain expected this week?',
    ],
  },
  mr: {
    brand: 'क्रॉप हेल्थ मॉनिटर',
    nav: { overview: 'आढावा', compare: 'तुलना', workflow: 'कसे चालते', studio: 'शेत स्टुडिओ' },
    openStudio: 'स्टुडिओ उघडा',
    heroEyebrow: 'इंटरअ‍ॅक्टिव्ह फ्रंटएंड पूर्वावलोकन · नमुना माहिती',
    heroTitle: 'संपूर्ण शेत बदलण्यापूर्वी योग्य ओळीवर पोहोचा.',
    heroLead:
      'मोफत उपग्रह प्रतिमा तुमच्या सीमेतील बदल दाखवतात. तारखांची तुलना करा, हवामान पहा आणि प्रत्यक्ष शेतात जाऊन खात्री करा.',
    heroCtaPrimary: 'शेत स्टुडिओ सुरू करा',
    heroCtaSecondary: 'तुलना सरकवून पहा',
    compareHeading: 'एक शेत. तीन दृष्टीकोन.',
    compareLead:
      'शेतावर रेषा सरकवा किंवा थर निवडा. कोणत्याही क्रमांकित खूणेवर क्लिक करून साधी सूचना वाचा.',
    compareModes: { visible: 'नैसर्गिक रंग', stress: 'हिरवळीतील बदल', radar: 'रडार ओलावा' },
    workflowHeading: 'डेस्कसाठी नाही, शेतातील पाहणीसाठी.',
    studioHeading: 'इंटरअ‍ॅक्टिव्ह शेत स्टुडिओ',
    studioLead:
      'तीन सत्यापित महाराष्ट्र संदर्भ प्रदेश पहा, भेटींची नोंद करा, नवीन सीमा आखून क्षेत्रफळ मोजा किंवा आपल्या भाषेत प्रश्न विचारा.',
    demoBanner: 'फ्रंटएंड पूर्वावलोकन: खरे महाराष्ट्र निर्देशांक, Sentinel तारखा व Open-Meteo हवामान (लॉगिनपूर्वी हिरवळ आलेख संदर्भासाठी).',
    truthHeading: 'उपग्रह कुठे पाहावे ते सांगतो. कारण फक्त प्रत्यक्ष पाहणीतूनच कळते.',
    truthBody:
      'बदल दिसणे म्हणजे बंद ठिबक, असमान पेरणी किंवा ओलाव्याचा फरक असू शकतो. आम्ही कधीही खात्रीशीर रोगनिदान करत नाही — प्रत्येक सूचनेसोबत तारीख व स्पष्ट क्षेत्र दिले जाते.',
    askHeading: 'माहितीवर आधारित प्रश्नोत्तरे',
    askPlaceholder: 'निवडलेल्या शेताबद्दल विचारा…',
    askSend: 'विचारा',
    askSamples: [
      'कोणता भाग प्रथम तपासावा?',
      'शेवटची स्वच्छ प्रतिमा कधी आली?',
      'या आठवड्यात पाऊस आहे का?',
    ],
  },
  hi: {
    brand: 'क्रॉप हेल्थ मॉनिटर',
    nav: { overview: 'सारांश', compare: 'तुलना', workflow: 'कैसे काम करता है', studio: 'फ़ील्ड स्टूडियो' },
    openStudio: 'स्टूडियो खोलें',
    heroEyebrow: 'इंटरैक्टिव फ़्रंटएंड पूर्वावलोकन · नमूना डेटा',
    heroTitle: 'पूरा खेत बदलने से पहले सही कतार तक पहुँचें।',
    heroLead:
      'मुफ़्त सैटेलाइट दृश्य आपकी सीमा के भीतर बदलाव दिखाते हैं। तारीखों की तुलना करें, मौसम देखें और खेत में जाकर पुष्टि करें।',
    heroCtaPrimary: 'फ़ील्ड स्टूडियो खोलें',
    heroCtaSecondary: 'तुलना खिसकाकर देखें',
    compareHeading: 'एक खेत। तीन दृष्टिकोण।',
    compareLead:
      'खेत के ऊपर डिवाइडर खिसकाएँ या लेयर चुनें। किसी भी चिह्न पर क्लिक कर सीधी सलाह पढ़ें।',
    compareModes: { visible: 'प्राकृतिक रंग', stress: 'हरियाली बदलाव', radar: 'रडार नमी' },
    workflowHeading: 'डेस्क के लिए नहीं, खेत की पैदल जाँच के लिए।',
    studioHeading: 'इंटरैक्टिव फ़ील्ड स्टूडियो',
    studioLead:
      'तीन सत्यापित महाराष्ट्र संदर्भ क्षेत्र देखें, दौरे दर्ज करें, नई सीमा बनाकर रकबा जानें या तीन भाषाओं में सवाल पूछें।',
    demoBanner: 'फ़्रंटएंड पूर्वावलोकन: वास्तविक महाराष्ट्र निर्देशांक, Sentinel पास तारीखें और Open-Meteo मौसम (साइन इन तक हरियाली ग्राफ़ संदर्भ प्रोफ़ाइल)।',
    truthHeading: 'सैटेलाइट बताता है कहाँ देखें। कारण सिर्फ़ मिट्टी पर जाकर पता चलता है।',
    truthBody:
      'हरियाली में कमी बंद ड्रिप, असमान बुवाई या छाया के कारण हो सकती है। यह ऐप कभी पक्का रोग-निदान नहीं बताता — हर संकेत के साथ तारीख़ और साफ़ क्षेत्र दिखाया जाता है।',
    askHeading: 'तथ्यों पर आधारित प्रश्नोत्तर',
    askPlaceholder: 'चुने गए खेत के बारे में पूछें…',
    askSend: 'पूछें',
    askSamples: [
      'कौन सा हिस्सा पहले जाँचें?',
      'आख़िरी साफ़ दृश्य कब आया?',
      'इस सप्ताह बारिश की संभावना है?',
    ],
  },
}

export function answerDemoQuestion(farm: DemoFarm, lang: Lang, question: string): string {
  const q = question.toLowerCase()
  const top = farm.zones[0]
  const fcstDays = farm.weather.filter(d => d.kind === 'fcst')
  const rainTotal = fcstDays.reduce((sum, d) => sum + d.rainMm, 0)
  const tileNote = farm.mgrsTile ? ` (${farm.mgrsTile})` : ''

  if (q.includes('rain') || q.includes('weather') || q.includes('पाऊस') || q.includes('हवामान') || q.includes('बारिश') || q.includes('मौसम')) {
    if (fcstDays.length === 0) {
      if (lang === 'mr') return `${farm.name}: हवामान माहिती उपलब्ध नाही. Open-Meteo साठी लॉगिन करा.`
      if (lang === 'hi') return `${farm.name}: मौसम जानकारी उपलब्ध नहीं। Open-Meteo के लिए साइन इन करें।`
      return `${farm.name}: Live weather was not fetched for this plot yet. Sign in for cached Open-Meteo updates.`
    }
    const minT = Math.min(...fcstDays.map(d => d.minC)).toFixed(1)
    const maxT = Math.max(...fcstDays.map(d => d.maxC)).toFixed(1)
    if (lang === 'mr')
      return `${farm.name}: पुढील ${fcstDays.length} दिवसांत ${rainTotal.toFixed(1)} मिमी पाऊस व तापमान ${minT}°–${maxT}°C राहण्याचा अंदाज आहे (Open-Meteo).`
    if (lang === 'hi')
      return `${farm.name}: अगले ${fcstDays.length} दिनों में ${rainTotal.toFixed(1)} मिमी बारिश और तापमान ${minT}°–${maxT}°C रहने का अनुमान है (Open-Meteo)।`
    return `${farm.name}: Open-Meteo forecasts ${rainTotal.toFixed(1)} mm rain with ${minT}°–${maxT}°C temperatures across the next ${fcstDays.length} days.`
  }

  if (q.includes('crop') || q.includes('sow') || q.includes('area') || q.includes('acre') || q.includes('7/12') || q.includes('पीक') || q.includes('पेरणी') || q.includes('क्षेत्र') || q.includes('फसल') || q.includes('बुवाई')) {
    const label = farm.cycleLabel?.[lang] ?? (lang === 'mr' ? 'पेरणी' : lang === 'hi' ? 'बुवाई' : 'Sown')
    if (lang === 'mr')
      return `${farm.name} (${farm.village}): पीक ${farm.crop.mr}, ${label}: ${farm.sownDate}, क्षेत्रफळ ${farm.acres} एकर (${farm.hectares} हेक्टर), निर्देशांक ${farm.coords}.`
    if (lang === 'hi')
      return `${farm.name} (${farm.village}): फसल ${farm.crop.hi}, ${label}: ${farm.sownDate}, क्षेत्रफल ${farm.acres} एकड़ (${farm.hectares} हेक्टेयर), निर्देशांक ${farm.coords}।`
    return `${farm.name} (${farm.village}): ${farm.crop.en}, ${label} ${farm.sownDate}, ${farm.acres} acres (${farm.hectares} ha) at ${farm.coords}.`
  }

  if (q.includes('clear') || q.includes('last') || q.includes('date') || q.includes('कधी') || q.includes('कब')) {
    if (farm.scenes.length === 0) {
      if (lang === 'mr') return `${farm.name}: या नवीन सीमेसाठी अद्याप उपग्रह पास जोडलेले नाहीत. थेट Sentinel-2 शोधण्यासाठी लॉगिन करा.`
      if (lang === 'hi') return `${farm.name}: इस नई सीमा के लिए अभी सैटेलाइट पास नहीं जुड़े हैं। लाइव Sentinel-2 खोज के लिए साइन इन करें।`
      return `${farm.name}: No satellite passes fetched yet for this custom boundary. Sign in to run live Copernicus Sentinel-2/1 search.`
    }
    const clearest = [...farm.scenes].sort((a, b) => b.clearPct - a.clearPct)[0]
    if (lang === 'mr')
      return `${farm.name}: शेवटचा पास ${farm.lastClearDate}${tileNote} (${farm.clearPct}% स्पष्ट). सर्वात स्पष्ट अलीकडचा पास: ${clearest.date} (${clearest.clearPct}% स्वच्छ).`
    if (lang === 'hi')
      return `${farm.name}: आख़िरी पास ${farm.lastClearDate}${tileNote} (${farm.clearPct}% साफ़)। सबसे साफ़ पास: ${clearest.date} (${clearest.clearPct}% साफ़)।`
    return `${farm.name}: Latest pass${tileNote} was ${farm.lastClearDate} (${farm.clearPct}% clear). Clearest recent pass: ${clearest.date} (${clearest.clearPct}% clear).`
  }

  if (lang === 'mr')
    return `${farm.name}: ${top.label.mr} #${top.number} (${top.acres} एकर). ${top.action.mr}`
  if (lang === 'hi')
    return `${farm.name}: ${top.label.hi} #${top.number} (${top.acres} एकड़)। ${top.action.hi}`
  return `${farm.name}: Start with ${top.label.en} #${top.number} (${top.acres} acres). ${top.action.en}`
}
