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
  satellite: 'Sentinel-2 L2A' | 'Sentinel-1 RTC'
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
  acres: number
  hectares: number
  coords: string
  polygon: Array<[number, number]>
  summary: Record<Lang, string>
  lastClearDate: string
  clearPct: number
  zones: DemoZone[]
  scenes: DemoScene[]
  weather: DemoWeatherDay[]
  initialVisits: DemoVisit[]
}

export const DEMO_FARMS: DemoFarm[] = [
  {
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
    scenes: [
      { date: '2026-09-28', label: 'Sep 28', satellite: 'Sentinel-2 L2A', resolution: '10 m', clearPct: 82, medianGreenness: 0.58, rain7dMm: 28 },
      { date: '2026-10-14', label: 'Oct 14', satellite: 'Sentinel-2 L2A', resolution: '10 m', clearPct: 91, medianGreenness: 0.66, rain7dMm: 6 },
      { date: '2026-11-01', label: 'Nov 01', satellite: 'Sentinel-1 RTC', resolution: '10 m', clearPct: 100, medianGreenness: 0.69, rain7dMm: 0 },
      { date: '2026-11-14', label: 'Nov 14', satellite: 'Sentinel-2 L2A', resolution: '10 m', clearPct: 94, medianGreenness: 0.68, rain7dMm: 0 },
      { date: '2026-11-26', label: 'Nov 26', satellite: 'Sentinel-2 L2A', resolution: '10 m', clearPct: 89, medianGreenness: 0.64, rain7dMm: 2 },
      { date: '2026-12-14', label: 'Dec 14', satellite: 'Sentinel-2 L2A', resolution: '10 m', clearPct: 96, medianGreenness: 0.56, rain7dMm: 1.5 },
    ],
    weather: [
      { day: 'Thu', date: 'Dec 10', kind: 'obs', minC: 16, maxC: 30, rainMm: 0 },
      { day: 'Fri', date: 'Dec 11', kind: 'obs', minC: 17, maxC: 31, rainMm: 0 },
      { day: 'Sat', date: 'Dec 12', kind: 'obs', minC: 18, maxC: 31, rainMm: 1.5 },
      { day: 'Sun', date: 'Dec 13', kind: 'obs', minC: 17, maxC: 29, rainMm: 0 },
      { day: 'Mon', date: 'Dec 14', kind: 'fcst', minC: 16, maxC: 30, rainMm: 0 },
      { day: 'Tue', date: 'Dec 15', kind: 'fcst', minC: 15, maxC: 30, rainMm: 0 },
      { day: 'Wed', date: 'Dec 16', kind: 'fcst', minC: 16, maxC: 31, rainMm: 0.5 },
    ],
    initialVisits: [
      {
        id: 'v-101',
        date: '2026-12-15',
        patch: 'Patch #1',
        note: 'Two blocked drippers near row 4; soil dry at 6 cm depth. Flushed line and marked for next satellite pass.',
        outcome: 'dry_soil',
      },
    ],
  },
  {
    id: 'narmada-soybean',
    name: 'Narmada Soybean East',
    village: 'Jalna, Maharashtra',
    crop: { en: 'Soybean', mr: 'सोयाबीन', hi: 'सोयाबीन' },
    sownDate: '2026-07-02',
    acres: 6.4,
    hectares: 2.59,
    coords: '19.834°N  75.881°E',
    polygon: [
      [14, 28],
      [82, 24],
      [86, 76],
      [18, 72],
    ],
    summary: {
      en: 'Uniform green canopy across the plot. No urgent stress patch detected in the latest clear sky pass.',
      mr: 'संपूर्ण शेतात एकसमान हिरवळ दिसत आहे. शेवटच्या स्वच्छ प्रतिमेत तातडीचा भाग आढळला नाही.',
      hi: 'पूरे खेत में समान हरियाली है। नवीनतम साफ दृश्य में कोई तात्कालिक तनाव क्षेत्र नहीं मिला।',
    },
    lastClearDate: '2026-12-12',
    clearPct: 99,
    zones: [
      {
        id: 'ns-1',
        number: 1,
        label: { en: 'Stable', mr: 'स्थिर', hi: 'स्थिर' },
        severity: 'stable',
        acres: 6.4,
        deltaNdvi: 0.03,
        xPct: 50,
        yPct: 50,
        radiusPct: 14,
        action: {
          en: 'Routine walk during scheduled irrigation. Keep boundary active for next cloud-free pass.',
          mr: 'नियमित सिंचनाच्या वेळी नेहमीप्रमाणे पाहणी करा.',
          hi: 'नियमित सिंचाई के दौरान सामान्य जांच जारी रखें।',
        },
        evidence: {
          en: '99% clear field coverage; greenness steady within ±0.03 against prior scene.',
          mr: '९९% स्वच्छ दृश्य; मागील प्रतिमेच्या तुलनेत बदल स्थिर.',
          hi: '99% साफ दृश्य; पिछले दृश्य की तुलना में बदलाव स्थिर।',
        },
      },
    ],
    scenes: [
      { date: '2026-09-25', label: 'Sep 25', satellite: 'Sentinel-2 L2A', resolution: '10 m', clearPct: 76, medianGreenness: 0.54, rain7dMm: 18 },
      { date: '2026-10-12', label: 'Oct 12', satellite: 'Sentinel-2 L2A', resolution: '10 m', clearPct: 95, medianGreenness: 0.64, rain7dMm: 4 },
      { date: '2026-10-30', label: 'Oct 30', satellite: 'Sentinel-2 L2A', resolution: '10 m', clearPct: 92, medianGreenness: 0.67, rain7dMm: 0 },
      { date: '2026-11-16', label: 'Nov 16', satellite: 'Sentinel-2 L2A', resolution: '10 m', clearPct: 98, medianGreenness: 0.68, rain7dMm: 0 },
      { date: '2026-11-29', label: 'Nov 29', satellite: 'Sentinel-1 RTC', resolution: '10 m', clearPct: 100, medianGreenness: 0.69, rain7dMm: 0 },
      { date: '2026-12-12', label: 'Dec 12', satellite: 'Sentinel-2 L2A', resolution: '10 m', clearPct: 99, medianGreenness: 0.71, rain7dMm: 0 },
    ],
    weather: [
      { day: 'Thu', date: 'Dec 10', kind: 'obs', minC: 14, maxC: 28, rainMm: 0 },
      { day: 'Fri', date: 'Dec 11', kind: 'obs', minC: 14, maxC: 29, rainMm: 0 },
      { day: 'Sat', date: 'Dec 12', kind: 'obs', minC: 15, maxC: 29, rainMm: 0 },
      { day: 'Sun', date: 'Dec 13', kind: 'obs', minC: 15, maxC: 28, rainMm: 0 },
      { day: 'Mon', date: 'Dec 14', kind: 'fcst', minC: 14, maxC: 29, rainMm: 0 },
      { day: 'Tue', date: 'Dec 15', kind: 'fcst', minC: 14, maxC: 30, rainMm: 0 },
      { day: 'Wed', date: 'Dec 16', kind: 'fcst', minC: 15, maxC: 30, rainMm: 0 },
    ],
    initialVisits: [],
  },
  {
    id: 'krishna-grape',
    name: 'Krishna Grape Block',
    village: 'Niphad, Nashik',
    crop: { en: 'Grapes (Thompson)', mr: 'द्राक्षे', hi: 'अंगूर' },
    sownDate: '2026-04-18',
    acres: 4.18,
    hectares: 1.69,
    coords: '20.079°N  74.104°E',
    polygon: [
      [26, 18],
      [78, 22],
      [84, 58],
      [58, 84],
      [18, 68],
    ],
    summary: {
      en: 'Latest optical pass had partial cloud haze (61% clear). Confirm trellis rows near the north tank manually.',
      mr: 'शेवटच्या प्रतिमेत काही ढगाळ भाग होता (६१% स्वच्छ). उत्तरेकडील टाकीजवळील ओळी प्रत्यक्ष पहा.',
      hi: 'पिछले दृश्य में आंशिक बादल थे (61% साफ)। उत्तरी टैंक के पास कतारों की प्रत्यक्ष जांच करें।',
    },
    lastClearDate: '2026-12-06',
    clearPct: 61,
    zones: [
      {
        id: 'kg-1',
        number: 1,
        label: { en: 'Watch', mr: 'लक्ष ठेवा', hi: 'निगरानी रखें' },
        severity: 'watch',
        acres: 0.41,
        deltaNdvi: -0.14,
        xPct: 44,
        yPct: 32,
        radiusPct: 10,
        action: {
          en: 'Inspect underside of leaves near the north water tank for early moisture stress or fungal signs.',
          mr: 'उत्तरेकडील टाकीजवळ पानांच्या खालच्या बाजूची तपासणी करा.',
          hi: 'उत्तरी टैंक के पास पत्तियों की निचली सतह जांचें।',
        },
        evidence: {
          en: 'Partial-cloud scene (39% masked unknown). Flag kept conservative until next clear pass.',
          mr: 'आंशिक ढगाळ प्रतिमा (३९% अज्ञात). पुढील स्वच्छ दृश्याची प्रतीक्षा.',
          hi: 'आंशिक बादल वाला दृश्य (39% अज्ञात)। अगले साफ दृश्य तक सतर्क संकेत।',
        },
      },
    ],
    scenes: [
      { date: '2026-09-22', label: 'Sep 22', satellite: 'Sentinel-2 L2A', resolution: '10 m', clearPct: 71, medianGreenness: 0.49, rain7dMm: 36 },
      { date: '2026-10-15', label: 'Oct 15', satellite: 'Sentinel-2 L2A', resolution: '10 m', clearPct: 88, medianGreenness: 0.56, rain7dMm: 12 },
      { date: '2026-11-02', label: 'Nov 02', satellite: 'Sentinel-2 L2A', resolution: '10 m', clearPct: 90, medianGreenness: 0.61, rain7dMm: 4 },
      { date: '2026-11-19', label: 'Nov 19', satellite: 'Sentinel-1 RTC', resolution: '10 m', clearPct: 100, medianGreenness: 0.60, rain7dMm: 0 },
      { date: '2026-11-28', label: 'Nov 28', satellite: 'Sentinel-2 L2A', resolution: '10 m', clearPct: 83, medianGreenness: 0.58, rain7dMm: 3 },
      { date: '2026-12-06', label: 'Dec 06', satellite: 'Sentinel-2 L2A', resolution: '10 m', clearPct: 61, medianGreenness: 0.52, rain7dMm: 7.5 },
    ],
    weather: [
      { day: 'Thu', date: 'Dec 10', kind: 'obs', minC: 12, maxC: 26, rainMm: 2 },
      { day: 'Fri', date: 'Dec 11', kind: 'obs', minC: 13, maxC: 27, rainMm: 5.5 },
      { day: 'Sat', date: 'Dec 12', kind: 'obs', minC: 12, maxC: 26, rainMm: 0 },
      { day: 'Sun', date: 'Dec 13', kind: 'obs', minC: 11, maxC: 25, rainMm: 0 },
      { day: 'Mon', date: 'Dec 14', kind: 'fcst', minC: 12, maxC: 27, rainMm: 0 },
      { day: 'Tue', date: 'Dec 15', kind: 'fcst', minC: 13, maxC: 27, rainMm: 0 },
      { day: 'Wed', date: 'Dec 16', kind: 'fcst', minC: 13, maxC: 28, rainMm: 1 },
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
      'Explore three synthetic Maharashtra fields, log ground visits, sketch a custom boundary for live acreage, or ask questions in three languages.',
    demoBanner: 'Frontend preview with synthetic sample data — backend and live satellite feeds plug in later.',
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
      'तीन नमुना शेते पहा, भेटींची नोंद करा, नवीन सीमा आखून क्षेत्रफळ मोजा किंवा आपल्या भाषेत प्रश्न विचारा.',
    demoBanner: 'हे नमुना माहितीसह फ्रंटएंड पूर्वावलोकन आहे — बॅकएंड आणि थेट उपग्रह सेवा नंतर जोडल्या जातील.',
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
      'तीन नमूना खेत देखें, दौरे दर्ज करें, नई सीमा बनाकर रकबा जानें या तीन भाषाओं में सवाल पूछें।',
    demoBanner: 'यह नमूना डेटा के साथ फ़्रंटएंड पूर्वावलोकन है — बैकएंड और लाइव सैटेलाइट बाद में जोड़े जाएँगे।',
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
  const rainTotal = farm.weather.filter(d => d.kind === 'fcst').reduce((sum, d) => sum + d.rainMm, 0)

  if (q.includes('rain') || q.includes('weather') || q.includes('पाऊस') || q.includes('बारिश')) {
    if (lang === 'mr')
      return `${farm.name}: पुढील ३ दिवसांत सुमारे ${rainTotal.toFixed(1)} मिमी पावसाचा अंदाज आहे (नमुना हवामान डेटा).`
    if (lang === 'hi')
      return `${farm.name}: अगले 3 दिनों में लगभग ${rainTotal.toFixed(1)} मिमी बारिश का अनुमान है (नमूना मौसम डेटा)।`
    return `${farm.name}: Forecast shows ${rainTotal.toFixed(1)} mm rain across the next 3 days (synthetic demo weather).`
  }

  if (q.includes('clear') || q.includes('last') || q.includes('date') || q.includes('कधी') || q.includes('कब')) {
    if (lang === 'mr')
      return `${farm.name}: शेवटची स्वच्छ प्रतिमा ${farm.lastClearDate} रोजी (${farm.clearPct}% स्पष्ट दृश्य).`
    if (lang === 'hi')
      return `${farm.name}: आख़िरी साफ़ दृश्य ${farm.lastClearDate} का है (${farm.clearPct}% साफ़)।`
    return `${farm.name}: Last clear observation was ${farm.lastClearDate} with ${farm.clearPct}% clear field coverage.`
  }

  if (lang === 'mr')
    return `${farm.name}: ${top.label.mr} #${top.number} (${top.acres} एकर). ${top.action.mr}`
  if (lang === 'hi')
    return `${farm.name}: ${top.label.hi} #${top.number} (${top.acres} एकड़)। ${top.action.hi}`
  return `${farm.name}: Start with ${top.label.en} #${top.number} (${top.acres} acres). ${top.action.en}`
}
