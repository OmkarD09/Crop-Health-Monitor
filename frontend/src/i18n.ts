import type { Lang, ZoneClass } from './api'

export const LANG_LABELS: Record<Lang, string> = {
  en: 'English',
  mr: 'मराठी',
  hi: 'हिन्दी',
}

export const SPEECH_LOCALES: Record<Lang, string> = {
  en: 'en-IN',
  mr: 'mr-IN',
  hi: 'hi-IN',
}

export type AppTab = 'home' | 'my-farm' | 'alerts' | 'ask-ai' | 'profile'

export const TAB_ORDER: AppTab[] = ['home', 'my-farm', 'alerts', 'ask-ai', 'profile']

export const ZONE_SYMBOLS: Record<ZoneClass, string> = {
  check_first: '!',
  moderate_decline: '▾',
  watch: '◦',
  stable: '✓',
  insufficient_data: '?',
  possible_water: '≈',
}

export const ZONE_CLASS_NAMES: Record<Lang, Record<ZoneClass, string>> = {
  en: {
    check_first: 'Check first',
    moderate_decline: 'Moderate decline',
    watch: 'Watch',
    stable: 'Stable',
    insufficient_data: 'Insufficient data',
    possible_water: 'Possible surface water',
  },
  mr: {
    check_first: 'प्रथम तपासा',
    moderate_decline: 'मध्यम घट',
    watch: 'लक्ष ठेवा',
    stable: 'स्थिर',
    insufficient_data: 'अपुरी माहिती',
    possible_water: 'संभाव्य पृष्ठभाग पाणी',
  },
  hi: {
    check_first: 'पहले जांचें',
    moderate_decline: 'मध्यम कमी',
    watch: 'निगरानी रखें',
    stable: 'स्थिर',
    insufficient_data: 'कम जानकारी',
    possible_water: 'संभावित सतही पानी',
  },
}

export const UI_COPY: Record<
  Lang,
  {
    skipToContent: string
    brandName: string
    systemStatus: string
    signOut: string
    myFarms: string
    allFarms: string
    addFarm: string
    addFirstFarm: string
    editBoundary: string
    tabs: Record<AppTab, { label: string; question: string }>
    home: {
      eyebrow: string
      title: string
      subtitle: string
      emptyHeading: string
      emptyBody: string
      priorityBadgeHigh: string
      priorityBadgeClear: string
      priorityBadgeEmpty: string
      priorityBadgeUnclear: string
      noAnalysisYetTitle: string
      noAnalysisYetStep: string
      cloudyTitle: string
      cloudyStep: string
      clearFieldTitle: string
      clearFieldStep: string
      actionWalkPrefix: string
      lastUsableImage: string
      noUsableDate: string
      clearCoverage: string
      unknownCoverage: string
      staleWarning: (days: number, date: string) => string
      weatherSummary: string
      weatherUnavailable: string
      listenAloud: string
      stopReading: string
      showTranscript: string
      transcriptLabel: string
      speechUnsupportedNote: string
      openPriorityPatch: string
      getSatelliteImage: string
      askAiField: string
      savedFieldsHeading: string
      openFarm: string
      selectActiveFarm: string
      checkOnFootReminder: string
      savedFarmsCount: (n: number) => string
      ownerPrivacyNote: string
      boundarySaved: string
      loadMoreFarms: string
    }
    alertsTab: {
      eyebrow: string
      heading: string
      subtitle: string
      runCheck: string
      checking: string
      weatherTitle: string
      available: string
      unavailable: string
      recentObserved: string
      forecast: string
      monitoringHealth: string
      notChecked: string
      lastSuccess: string
      noneRecorded: string
      acknowledge: string
      acknowledged: string
      noAlertsYet: string
      timelineTitle: string
      timelineEmpty: string
      alertsDisabledBanner: string
      severityLabels: { high: string; medium: string; low: string }
    }
    askAiTab: {
      eyebrow: string
      heading: string
      subtitle: string
      noAnalysisTitle: string
      noAnalysisBody: string
      goToMyFarm: string
      questionLabel: string
      questionPlaceholder: string
      submitButton: string
      checkingButton: string
      voiceAsk: string
      voiceListening: string
      voiceUnsupported: string
      listenAnswer: string
      stopAnswer: string
      verifiedAnswer: string
      exampleQuestionsLabel: string
      examples: string[]
      techEvalTitle: string
      techEvalSubtitle: string
      runMl: string
    }
    profileTab: {
      eyebrow: string
      heading: string
      subtitle: string
      accountHeading: string
      usernameLabel: string
      farmsCountLabel: string
      languageHeading: string
      languageHelp: string
      accessibilityHeading: string
      largeTextLabel: string
      largeTextHelp: string
      readAloudLabel: string
      readAloudHelp: string
      alertsLabel: string
      alertsHelp: string
      savedNote: string
      savingNote: string
      diagnosticsLink: string
      limitationTitle: string
      limitationBody: string
    }
  }
> = {
  en: {
    skipToContent: 'Skip to main content',
    brandName: 'Crop Health Monitor',
    systemStatus: 'System status',
    signOut: 'Sign out',
    myFarms: 'My farms',
    allFarms: 'All farms',
    addFarm: 'Add farm',
    addFirstFarm: 'Add your first farm',
    editBoundary: 'Edit boundary',
    tabs: {
      home: { label: 'Home', question: 'Where should I start?' },
      'my-farm': { label: 'My Farm', question: 'Where is the patch?' },
      alerts: { label: 'Alerts', question: 'What changed?' },
      'ask-ai': { label: 'Ask AI', question: 'What should I check?' },
      profile: { label: 'Profile', question: 'Language & preferences' },
    },
    home: {
      eyebrow: 'WHERE TO START TODAY',
      title: 'Today’s field summary',
      subtitle: 'See which patch needs a walk first, when the last clear sky image arrived, and what to check on foot.',
      emptyHeading: 'Your first farm belongs here',
      emptyBody: 'Give your farm a name, mark its corners and see its area. We will keep the details ready for your next visit.',
      priorityBadgeHigh: '! Priority check',
      priorityBadgeClear: '✓ Steady coverage',
      priorityBadgeEmpty: '◦ Needs first check',
      priorityBadgeUnclear: '? Unclear / cloudy',
      noAnalysisYetTitle: 'No satellite check run yet for this field',
      noAnalysisYetStep: 'Open My Farm and fetch the latest clear-sky view to locate any patch that needs checking.',
      cloudyTitle: 'No clear sky image in the latest search',
      cloudyStep: 'Cloud or missing pixels covered the field. Missing area is never assumed healthy—try a wider date window or inspect plants in person.',
      clearFieldTitle: 'No urgent change patch flagged right now',
      clearFieldStep: 'Walk routine border rows and check soil moisture as usual, or review individual field spots in My Farm.',
      actionWalkPrefix: 'Next step:',
      lastUsableImage: 'Last usable image',
      noUsableDate: 'No clear image yet',
      clearCoverage: 'clear field view',
      unknownCoverage: 'cloud / unknown',
      staleWarning: (days, date) =>
        `Observation notice: last clear image is ${days} days old (captured ${date}). Request a fresher check before acting.`,
      weatherSummary: 'Local weather context',
      weatherUnavailable: 'Weather forecast unavailable offline — your saved boundaries and inspection maps remain active.',
      listenAloud: 'Read aloud',
      stopReading: 'Stop audio',
      showTranscript: 'Spoken transcript fallback',
      transcriptLabel: 'Readable voice summary (always available without audio)',
      speechUnsupportedNote: 'Device speech playback is unavailable here; the full spoken summary is shown below.',
      openPriorityPatch: 'Open priority patch',
      getSatelliteImage: 'Get satellite image',
      askAiField: 'Ask AI',
      savedFieldsHeading: 'My farms',
      openFarm: 'Open farm',
      selectActiveFarm: 'Selected field',
      checkOnFootReminder: 'Field readings highlight where to look first—always confirm plants, soil moisture and water flow in person.',
      savedFarmsCount: n => `saved ${n === 1 ? 'farm' : 'farms'}`,
      ownerPrivacyNote: 'Only your farms appear here',
      boundarySaved: 'Boundary saved',
      loadMoreFarms: 'Load more farms',
    },
    alertsTab: {
      eyebrow: 'WHAT CHANGED · ALERTS & TIMELINE',
      heading: 'Weather and monitoring timeline',
      subtitle: 'Attributed local weather context, scheduled check status, deduplicated alerts and recovery history.',
      runCheck: 'Run monitoring check',
      checking: 'Checking…',
      weatherTitle: 'Local weather context',
      available: '✓ Available',
      unavailable: '! Unavailable',
      recentObserved: 'RECENT OBSERVED',
      forecast: 'FORECAST',
      monitoringHealth: 'Monitoring health',
      notChecked: 'Not checked yet',
      lastSuccess: 'Last successful check:',
      noneRecorded: 'None recorded yet',
      acknowledge: 'Acknowledge',
      acknowledged: '✓ Acknowledged',
      noAlertsYet: 'No change alerts flagged yet. Alerts appear automatically once comparable clear-sky checks find a drop.',
      timelineTitle: 'Alerts, visits & recovery timeline',
      timelineEmpty: 'No alerts, field visits or satellite observations recorded yet.',
      alertsDisabledBanner: 'Alert reminders are paused in Profile. Historical records remain shown below.',
      severityLabels: { high: '! High priority', medium: '▾ Moderate', low: '◦ Watch' },
    },
    askAiTab: {
      eyebrow: 'ASK AI · GROUNDED FIELD ASSISTANT',
      heading: 'Ask AI and model evaluation',
      subtitle: 'Answers stay strictly grounded in your measured field dates, coverage and patches, with plain-language advice.',
      noAnalysisTitle: 'No measured field image available yet',
      noAnalysisBody: 'Fetch a clear-sky field image in My Farm first so answers cite real dates and measured areas instead of guessing.',
      goToMyFarm: 'Open My Farm',
      questionLabel: 'Question',
      questionPlaceholder: 'Where should I walk first?',
      submitButton: 'Explain measurements',
      checkingButton: 'Checking models…',
      voiceAsk: 'Speak question',
      voiceListening: 'Listening…',
      voiceUnsupported: 'Voice input is unavailable in this browser — type a question or tap an example below.',
      listenAnswer: 'Read answer aloud',
      stopAnswer: 'Stop reading',
      verifiedAnswer: 'Verified answer',
      exampleQuestionsLabel: 'Example questions',
      examples: [
        'Where should I walk first?',
        'What does this image date and coverage tell me?',
        'Is this confirmed disease or do I need a field walk?',
      ],
      techEvalTitle: 'For reviewers & team: Model benchmark & XGBoost readiness (M01 / M03)',
      techEvalSubtitle: 'Compares K-Means and Isolation Forest against Phase 5 rules and checks supervised field label readiness.',
      runMl: 'Run ML comparison',
    },
    profileTab: {
      eyebrow: 'PROFILE · LANGUAGE & ACCESSIBILITY',
      heading: 'Farmer profile and preferences',
      subtitle: 'Switch between English, Marathi and Hindi across every screen and adjust reading and alert preferences.',
      accountHeading: 'Account details',
      usernameLabel: 'Username',
      farmsCountLabel: 'Saved fields',
      languageHeading: 'Preferred language',
      languageHelp: 'Dates, areas, uncertainty notes and recommended actions stay intact in every language.',
      accessibilityHeading: 'Reading & accessibility',
      largeTextLabel: 'Larger text & spacing',
      largeTextHelp: 'Increases readable font size across mobile and desktop without cutting off content.',
      readAloudLabel: 'Show voice & read-aloud controls',
      readAloudHelp: 'Enables spoken field summaries on Home and Ask AI with a permanent readable transcript.',
      alertsLabel: 'Inspection alert reminders',
      alertsHelp: 'Show priority change alert badges when new scenes flag a patch.',
      savedNote: 'Preferences saved to your profile.',
      savingNote: 'Saving preference…',
      diagnosticsLink: 'Open system health & PostGIS diagnostics',
      limitationTitle: 'How to use readings safely',
      limitationBody: 'Crop Health Monitor highlights unusual patches and recent weather context. It never diagnoses disease, deficiency or chemical treatment—verify on foot before acting.',
    },
  },
  mr: {
    skipToContent: 'मुख्य मजकुराकडे जा',
    brandName: 'क्रॉप हेल्थ मॉनिटर',
    systemStatus: 'सिस्टम स्थिती',
    signOut: 'बाहेर पडा',
    myFarms: 'माझी शेते',
    allFarms: 'सर्व शेते',
    addFarm: 'शेत जोडा',
    addFirstFarm: 'पहिले शेत जोडा',
    editBoundary: 'सीमा बदला',
    tabs: {
      home: { label: 'मुख्यपृष्ठ', question: 'कुठून सुरुवात करावी?' },
      'my-farm': { label: 'माझे शेत', question: 'कोणता भाग पहावा?' },
      alerts: { label: 'सूचना', question: 'काय बदलले?' },
      'ask-ai': { label: 'AI ला विचारा', question: 'काय तपासावे?' },
      profile: { label: 'प्रोफाइल', question: 'भाषा आणि पसंती' },
    },
    home: {
      eyebrow: 'आजची सुरुवात',
      title: 'आजचा शेत आढावा',
      subtitle: 'प्रथम कोणता भाग पाहायचा, शेवटची स्वच्छ प्रतिमा कधी आली आणि शेतात काय तपासायचे ते येथे पहा.',
      emptyHeading: 'तुमचे पहिले शेत येथे जोडा',
      emptyBody: 'शेताचे नाव आणि सीमा कोपरे भरा. क्षेत्रफळ व पुढील पाहणीची माहिती येथे तयार राहील.',
      priorityBadgeHigh: '! प्राधान्य तपासणी',
      priorityBadgeClear: '✓ स्थिर स्थिती',
      priorityBadgeEmpty: '◦ पहिली तपासणी बाकी',
      priorityBadgeUnclear: '? ढग / अपुरी माहिती',
      noAnalysisYetTitle: 'या शेतासाठी अजून उपग्रह तपासणी झालेली नाही',
      noAnalysisYetStep: 'माझे शेत उघडा आणि स्वच्छ दिवसाची प्रतिमा तपासा जेणेकरून तपासणीचा भाग दिसेल.',
      cloudyTitle: 'नवीन शोधामध्ये स्वच्छ आकाश असलेली प्रतिमा नाही',
      cloudyStep: 'ढग किंवा अस्पष्ट भागामुळे क्षेत्र झाकले होते. अज्ञात भाग कधीही निरोगी मानला जात नाही—दुसरी तारीख पहा किंवा प्रत्यक्ष शेत तपासा.',
      clearFieldTitle: 'सध्या तातडीच्या घसरणीचा भाग आढळलेला नाही',
      clearFieldStep: 'नेहमीप्रमाणे बांध आणि मातीची ओलावा तपासा, किंवा माझे शेत मध्ये भाग निहाय माहिती पहा.',
      actionWalkPrefix: 'पुढील पाऊल:',
      lastUsableImage: 'शेवटची स्वच्छ प्रतिमा',
      noUsableDate: 'अजून स्वच्छ प्रतिमा नाही',
      clearCoverage: 'स्वच्छ दिसणारा भाग',
      unknownCoverage: 'ढग / अज्ञात भाग',
      staleWarning: (days, date) =>
        `जुनी प्रतिमा सूचना: शेवटची स्वच्छ प्रतिमा ${days} दिवसांपूर्वी (${date}) घेतली होती. निर्णय घेण्यापूर्वी नवीन तपासणी करा.`,
      weatherSummary: 'स्थानिक हवामान संदर्भ',
      weatherUnavailable: 'ऑफलाइन असताना हवामान उपलब्ध नाही — तुमचा शेत नकाशा व पाहणी नोंदी सुरू राहतील.',
      listenAloud: 'ऐका',
      stopReading: 'थांबवा',
      showTranscript: 'वाचन मजकूर (Transcript)',
      transcriptLabel: 'वाचण्यायोग्य सारांश (आवाजाशिवायही नेहमी उपलब्ध)',
      speechUnsupportedNote: 'या ब्राउझरमध्ये आवाज उपलब्ध नाही; संपूर्ण सारांश खाली मजकुरात दिला आहे.',
      openPriorityPatch: 'प्राधान्य भाग पहा',
      getSatelliteImage: 'उपग्रह प्रतिमा मिळवा',
      askAiField: 'AI ला विचारा',
      savedFieldsHeading: 'माझी शेते',
      openFarm: 'शेत उघडा',
      selectActiveFarm: 'निवडलेले शेत',
      checkOnFootReminder: 'ही माहिती प्रथम कोठे पाहावे ते सुचवते — प्रत्यक्ष शेतात जाऊन पाने, माती व पाणी नक्की तपासा.',
      savedFarmsCount: () => 'नोंदवलेले शेत',
      ownerPrivacyNote: 'येथे फक्त तुमची शेते दिसतात',
      boundarySaved: 'सीमा जतन केली',
      loadMoreFarms: 'आणखी शेते पहा',
    },
    alertsTab: {
      eyebrow: 'काय बदलले · सूचना आणि इतिहास',
      heading: 'हवामान व निरीक्षण टाइमलाइन',
      subtitle: 'स्थानिक हवामान, नियमित तपासणीची स्थिती, एकच सूचना नोंद आणि पाहणी/सुधारणेचा स्वतंत्र इतिहास.',
      runCheck: 'तपासणी सुरू करा',
      checking: 'तपासत आहे…',
      weatherTitle: 'स्थानिक हवामान संदर्भ',
      available: '✓ उपलब्ध',
      unavailable: '! अनुपलब्ध',
      recentObserved: 'मागील नोंदी',
      forecast: 'अंदाज',
      monitoringHealth: 'तपासणी प्रणाली स्थिती',
      notChecked: 'अजून तपासले नाही',
      lastSuccess: 'शेवटची यशस्वी तपासणी:',
      noneRecorded: 'अजून नोंद नाही',
      acknowledge: 'पाहिले / मान्य करा',
      acknowledged: '✓ पाहिले आहे',
      noAlertsYet: 'अजून कोणतीही बदल सूचना नाही. मागील प्रतिमेशी तुलना झाल्यावर महत्त्वाचा बदल दिसल्यास सूचना येथे येईल.',
      timelineTitle: 'सूचना, पाहणी व पुढील मोजमाप इतिहास',
      timelineEmpty: 'अजून कोणतीही सूचना, शेत पाहणी किंवा उपग्रह नोंद नाही.',
      alertsDisabledBanner: 'प्रोफाइलमध्ये सूचना स्मरण बंद केले आहे. जुन्या नोंदी खाली दिसतील.',
      severityLabels: { high: '! जास्त प्राधान्य', medium: '▾ मध्यम बदल', low: '◦ लक्ष ठेवा' },
    },
    askAiTab: {
      eyebrow: 'AI सहाय्यक · मोजमापावर आधारित उत्तर',
      heading: 'AI ला विचारा आणि मॉडेल पडताळणी',
      subtitle: 'उत्तरे केवळ तुमच्या मोजलेल्या तारखा, क्षेत्रफळ आणि भागांवर आधारित असतात आणि तांत्रिक संज्ञा टाळतात.',
      noAnalysisTitle: 'अजून मोजलेली शेत प्रतिमा उपलब्ध नाही',
      noAnalysisBody: 'आधी माझे शेत मध्ये स्वच्छ उपग्रह प्रतिमा मिळवा जेणेकरून AI खऱ्या तारखा व क्षेत्रानुसार मार्गदर्शन करू शकेल.',
      goToMyFarm: 'माझे शेत उघडा',
      questionLabel: 'तुमचा प्रश्न',
      questionPlaceholder: 'मी प्रथम कोठे जाऊन पाहू?',
      submitButton: 'मोजमाप समजावून सांगा',
      checkingButton: 'तपासत आहे…',
      voiceAsk: 'बोलून विचारा',
      voiceListening: 'ऐकत आहे…',
      voiceUnsupported: 'या ब्राउझरमध्ये आवाज नोंद उपलब्ध नाही — खाली टाइप करा किंवा नमुना प्रश्न निवडा.',
      listenAnswer: 'उत्तर ऐका',
      stopAnswer: 'वाचन थांबवा',
      verifiedAnswer: 'पडताळलेले उत्तर',
      exampleQuestionsLabel: 'नमुना प्रश्न',
      examples: [
        'मी प्रथम कोठे जाऊन पाहू?',
        'शेवटची प्रतिमा तारीख व स्वच्छ क्षेत्र काय सांगते?',
        'ही रोगाची खात्री आहे का प्रत्यक्ष पाहणी करावी लागेल?',
      ],
      techEvalTitle: 'पडताळणी व टीमसाठी: मॉडेल तुलना आणि XGBoost स्थिती (M01 / M03)',
      techEvalSubtitle: 'नियम आधारित तपासणीशी तुलना आणि प्रत्यक्ष शेत नोंदींची संख्या दर्शवते.',
      runMl: 'ML तुलना चालवा',
    },
    profileTab: {
      eyebrow: 'प्रोफाइल · भाषा आणि सुलभता',
      heading: 'शेतकरी प्रोफाइल आणि पसंती',
      subtitle: 'सर्व स्क्रीनसाठी English, मराठी किंवा हिन्दी निवडा आणि मोठ्या अक्षरांची व वाचनाची सोय ठरवा.',
      accountHeading: 'खाते माहिती',
      usernameLabel: 'वापरकर्ता नाव',
      farmsCountLabel: 'नोंदवलेली शेते',
      languageHeading: 'आवडती भाषा',
      languageHelp: 'तारीख, एकर क्षेत्र, अनिश्चितता नोंद आणि पुढील तपासणी सूचना सर्व भाषांमध्ये जशाच्या तशा राहतात.',
      accessibilityHeading: 'वाचन व सुलभता',
      largeTextLabel: 'मोठा मजकूर आणि स्पष्ट बटणे',
      largeTextHelp: 'मोबाईल व संगणकावर अक्षरांचा आकार वाढवते.',
      readAloudLabel: 'मोठ्याने वाचन बटण दाखवा',
      readAloudHelp: 'मुख्यपृष्ठ आणि AI उत्तरांसाठी ऐकण्याची व लेखी सारांशाची सोय देते.',
      alertsLabel: 'शेत बदल सूचना दाखवा',
      alertsHelp: 'नवीन प्रतिमेमध्ये महत्त्वाचा बदल आढळल्यास सूचना दर्शवते.',
      savedNote: 'तुमची पसंती खात्यात जतन केली आहे.',
      savingNote: 'जतन होत आहे…',
      diagnosticsLink: 'सिस्टम स्थिती व डेटाबेस तपासणी उघडा',
      limitationTitle: 'नोंदी वापरताना काळजी घ्या',
      limitationBody: 'ही प्रणाली केवळ कुठे बदल दिसला ते दाखवते. ती रोग, कमतरता किंवा फवारणीचा निर्णय देत नाही—प्रत्यक्ष शेतात तपासा.',
    },
  },
  hi: {
    skipToContent: 'मुख्य सामग्री पर जाएं',
    brandName: 'क्रॉप हेल्थ मॉनिटर',
    systemStatus: 'सिस्टम स्थिति',
    signOut: 'लॉग आउट',
    myFarms: 'मेरे खेत',
    allFarms: 'सभी खेत',
    addFarm: 'खेत जोड़ें',
    addFirstFarm: 'अपना पहला खेत जोड़ें',
    editBoundary: 'सीमा बदलें',
    tabs: {
      home: { label: 'होम', question: 'कहाँ से शुरू करें?' },
      'my-farm': { label: 'मेरा खेत', question: 'कौन सा हिस्सा देखें?' },
      alerts: { label: 'अलर्ट', question: 'क्या बदला है?' },
      'ask-ai': { label: 'AI से पूछें', question: 'क्या जांच करें?' },
      profile: { label: 'प्रोफाइल', question: 'भाषा और सेटिंग्स' },
    },
    home: {
      eyebrow: 'आज कहाँ से शुरू करें',
      title: 'आज का खेत सारांश',
      subtitle: 'पहले किस हिस्से में जाना है, पिछली साफ छवि कब आई और खेत में क्या देखना है—सब यहाँ एक नजर में देखें।',
      emptyHeading: 'आपका पहला खेत यहाँ जुड़ेगा',
      emptyBody: 'अपने खेत का नाम और सीमा के कोने दर्ज करें। क्षेत्रफल और जांच विवरण यहाँ सुरक्षित रहेंगे।',
      priorityBadgeHigh: '! प्राथमिकता जांच',
      priorityBadgeClear: '✓ स्थिर स्थिति',
      priorityBadgeEmpty: '◦ पहली जांच बाकी',
      priorityBadgeUnclear: '? बादल / कम जानकारी',
      noAnalysisYetTitle: 'इस खेत के लिए अभी उपग्रह जांच नहीं हुई है',
      noAnalysisYetStep: 'मेरा खेत खोलें और साफ मौसम की छवि मंगाएं ताकि जांचने वाला हिस्सा दिख सके।',
      cloudyTitle: 'ताज़ा खोज में साफ आकाश वाली छवि नहीं मिली',
      cloudyStep: 'बादल या अस्पष्टता के कारण खेत ढका था। बिना दिखे हिस्से को कभी स्वस्थ नहीं माना जाता—नई तारीख चुनें या खेत में जाकर देखें।',
      clearFieldTitle: 'अभी तुरंत चिंता का कोई हिस्सा नहीं मिला है',
      clearFieldStep: 'सामान्य रूप से मेड़ और मिट्टी की नमी देखें, या मेरा खेत में अलग-अलग हिस्सों का विवरण जांचें।',
      actionWalkPrefix: 'अगला कदम:',
      lastUsableImage: 'पिछली उपयोगी छवि',
      noUsableDate: 'अभी कोई साफ छवि नहीं',
      clearCoverage: 'साफ दिखने वाला भाग',
      unknownCoverage: 'बादल / अज्ञात भाग',
      staleWarning: (days, date) =>
        `पुरानी छवि चेतावनी: पिछली साफ छवि ${days} दिन पुरानी है (${date})। कोई निर्णय लेने से पहले नई जांच चलाएं।`,
      weatherSummary: 'स्थानीय मौसम संदर्भ',
      weatherUnavailable: 'ऑफलाइन होने पर मौसम उपलब्ध नहीं है — आपके खेत का नक्शा और निरीक्षण काम करते रहेंगे।',
      listenAloud: 'सुनें',
      stopReading: 'रोकें',
      showTranscript: 'पढ़ने योग्य सारांश (Transcript)',
      transcriptLabel: 'लिखित सारांश (बिना ऑडियो के हमेशा उपलब्ध)',
      speechUnsupportedNote: 'इस ब्राउज़र में बोलकर पढ़ना उपलब्ध नहीं है; पूरा सारांश नीचे लिखा है।',
      openPriorityPatch: 'प्राथमिकता हिस्सा खोलें',
      getSatelliteImage: 'उपग्रह छवि मंगाएं',
      askAiField: 'AI से पूछें',
      savedFieldsHeading: 'मेरे खेत',
      openFarm: 'खेत खोलें',
      selectActiveFarm: 'चुना हुआ खेत',
      checkOnFootReminder: 'ये संकेत बताते हैं कि पहले कहाँ देखना है—पौधों, मिट्टी और सिंचाई की पुष्टि खेत में जाकर ही करें।',
      savedFarmsCount: () => 'दर्ज खेत',
      ownerPrivacyNote: 'यहाँ केवल आपके खेत दिखते हैं',
      boundarySaved: 'सीमा सहेजी गई',
      loadMoreFarms: 'और खेत लोड करें',
    },
    alertsTab: {
      eyebrow: 'क्या बदला · अलर्ट और इतिहास',
      heading: 'मौसम और निगरानी टाइमलाइन',
      subtitle: 'स्थानीय मौसम संदर्भ, जांच स्वास्थ्य, दोहराव-रहित अलर्ट और खेत दौरे बनाम अगली माप का अलग इतिहास।',
      runCheck: 'निगरानी जांच चलाएं',
      checking: 'जांच हो रही है…',
      weatherTitle: 'स्थानीय मौसम संदर्भ',
      available: '✓ उपलब्ध',
      unavailable: '! अनुपलब्ध',
      recentObserved: 'पिछले दिन',
      forecast: 'पूर्वानुमान',
      monitoringHealth: 'निगरानी प्रणाली स्थिति',
      notChecked: 'अभी जांच नहीं हुई',
      lastSuccess: 'पिछली सफल जांच:',
      noneRecorded: 'अभी कोई दर्ज नहीं',
      acknowledge: 'देखा / स्वीकारें',
      acknowledged: '✓ स्वीकार किया',
      noAlertsYet: 'अभी कोई बदलाव अलर्ट नहीं है। पिछली छवि से तुलना के बाद गिरावट मिलने पर अलर्ट यहाँ दिखेगा।',
      timelineTitle: 'अलर्ट, खेत दौरे और रिकवरी इतिहास',
      timelineEmpty: 'अभी कोई अलर्ट, खेत दौरा या उपग्रह माप दर्ज नहीं है।',
      alertsDisabledBanner: 'प्रोफाइल में अलर्ट सूचनाएँ रोकी गई हैं। पिछला रिकॉर्ड नीचे उपलब्ध है।',
      severityLabels: { high: '! उच्च प्राथमिकता', medium: '▾ मध्यम बदलाव', low: '◦ निगरानी' },
    },
    askAiTab: {
      eyebrow: 'AI सहायक · माप पर आधारित उत्तर',
      heading: 'AI से पूछें और मॉडल मूल्यांकन',
      subtitle: 'जवाब केवल आपके खेत की असली तारीख, क्षेत्रफल और माप से जुड़ते हैं और सरल भाषा में मिलते हैं।',
      noAnalysisTitle: 'अभी कोई मापी गई छवि उपलब्ध नहीं है',
      noAnalysisBody: 'पहले मेरा खेत में एक साफ छवि प्राप्त करें ताकि सहायक अनुमान के बिना असली तारीख और माप बता सके।',
      goToMyFarm: 'मेरा खेत खोलें',
      questionLabel: 'आपका सवाल',
      questionPlaceholder: 'मुझे पहले कहाँ जाकर देखना चाहिए?',
      submitButton: 'माप समझाएं',
      checkingButton: 'जांच हो रही है…',
      voiceAsk: 'बोलकर पूछें',
      voiceListening: 'सुन रहा है…',
      voiceUnsupported: 'इस ब्राउज़र में वॉइस इनपुट उपलब्ध नहीं है — नीचे टाइप करें या उदाहरण चुनें।',
      listenAnswer: 'उत्तर सुनें',
      stopAnswer: 'पढ़ना रोकें',
      verifiedAnswer: 'सत्यापित उत्तर',
      exampleQuestionsLabel: 'उदाहरण प्रश्न',
      examples: [
        'मुझे पहले कहाँ जाकर देखना चाहिए?',
        'पिछली छवि की तारीख और साफ हिस्सा क्या बताता है?',
        'क्या यह पक्की बीमारी है या खेत में जाकर देखना होगा?',
      ],
      techEvalTitle: 'समीक्षकों और टीम के लिए: मॉडल तुलना और XGBoost स्थिति (M01 / M03)',
      techEvalSubtitle: 'नियम आधार से तुलना और स्वतंत्र खेत निरीक्षण डेटा की उपलब्धता दिखाता है।',
      runMl: 'ML तुलना चलाएं',
    },
    profileTab: {
      eyebrow: 'प्रोफाइल · भाषा और सुगमता',
      heading: 'किसान प्रोफाइल और प्राथमिकताएँ',
      subtitle: 'हर स्क्रीन पर English, मराठी या हिन्दी बदलें और बड़े अक्षर व पढ़ने की सेटिंग चुनें।',
      accountHeading: 'खाता विवरण',
      usernameLabel: 'यूज़रनेम',
      farmsCountLabel: 'दर्ज खेत',
      languageHeading: 'पसंदीदा भाषा',
      languageHelp: 'हर भाषा में तारीख, एकड़ क्षेत्र, अनिश्चितता और जांच सुझाव स्पष्ट बने रहते हैं।',
      accessibilityHeading: 'पठन और सुगमता सेटिंग्स',
      largeTextLabel: 'बड़े अक्षर और चौड़े बटन',
      largeTextHelp: 'मोबाइल और कंप्यूटर पर पढ़ने में आसानी के लिए आकार बढ़ाता है।',
      readAloudLabel: 'सुनने और बोलने के बटन दिखाएं',
      readAloudHelp: 'होम और AI उत्तरों को पढ़कर सुनाने और लिखित प्रतिलेख देखने की सुविधा देता है।',
      alertsLabel: 'खेत बदलाव अलर्ट दिखाएं',
      alertsHelp: 'नई छवियों में बदलाव दिखने पर अलर्ट बैज और अनुस्मारक दिखाता है।',
      savedNote: 'आपकी सेटिंग खाते में सहेज दी गई है।',
      savingNote: 'सहेजा जा रहा है…',
      diagnosticsLink: 'सिस्टम स्वास्थ्य और PostGIS जांच खोलें',
      limitationTitle: 'माप का सुरक्षित उपयोग कैसे करें',
      limitationBody: 'यह ऐप पहले कहाँ देखना है यह बताता है। यह किसी रोग, पोषक तत्व कमी या दवा की पुष्टि नहीं करता—खेत में जाकर जांच जरूर करें।',
    },
  },
}

export function ageInDays(isoDate: string | null | undefined): number | null {
  if (!isoDate) return null
  const parsed = Date.parse(isoDate.slice(0, 10) + 'T00:00:00Z')
  if (Number.isNaN(parsed)) return null
  const now = new Date()
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  return Math.max(0, Math.round((todayUtc - parsed) / 86400_000))
}
