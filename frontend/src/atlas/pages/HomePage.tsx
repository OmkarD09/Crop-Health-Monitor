import { useEffect, useLayoutEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { ArrowRight } from 'lucide-react'
import heroAerial from '../../assets/hero-aerial.jpg'
import farmerWalk from '../../assets/farmer-walk.jpg'
import leafMacro from '../../assets/leaf-macro.jpg'
import { HOME_SHOWCASE_FARM, SITE_COPY, type Lang } from '../../data/demoFarms'
import { useAtlas } from '../AtlasContext'
import OrbitalCompare from '../components/OrbitalCompare'

gsap.registerPlugin(ScrollTrigger)

const HOME_COPY: Record<
  Lang,
  {
    ctaPrimary: string
    ctaSecondary: string
    gatewayCompareTitle: string
    gatewayCompareMeta: string
    gatewayCompareDesc: string
    gatewayFarmsTitle: string
    gatewayFarmsDesc: (count: number, acres: string) => string
    gatewayAlertsTitle: string
    gatewayAlertsDesc: (open: number) => string
    compareMoreText: string
    compareMoreBtn: string
    workflowSteps: Array<{ title: string; body: string }>
    metaPass: string
    metaRadar: string
    metaLangs: string
    metaDemo: string
  }
> = {
  en: {
    ctaPrimary: 'Explore my fields',
    ctaSecondary: 'Compare satellite pass',
    gatewayCompareTitle: 'Orbital compare',
    gatewayCompareMeta: 'Before / after slider',
    gatewayCompareDesc: 'Slide natural colour against canopy shift and radar moisture across each field.',
    gatewayFarmsTitle: 'Saved fields',
    gatewayFarmsDesc: (count, acres) => `${count} fields tracked (${acres} ac total). Open any plot for history and visit logs.`,
    gatewayAlertsTitle: 'Open alerts',
    gatewayAlertsDesc: open =>
      open > 0
        ? `${open} unreviewed check lead${open === 1 ? '' : 's'} paired with 7-day weather context.`
        : 'All inspection leads reviewed. Check 7-day weather context.',
    compareMoreText: 'Switch between every saved plot and browse the full Sentinel scene archive.',
    compareMoreBtn: 'Open full compare',
    workflowSteps: [
      {
        title: 'Trace your boundary once',
        body: 'Click your field corners on the survey canvas. Area calculates immediately in acres and hectares.',
      },
      {
        title: 'Compare dated satellite passes',
        body: 'Switch between natural colour, canopy shift, and radar moisture whenever a new Sentinel scene clears the clouds.',
      },
      {
        title: 'Walk straight to the flagged row',
        body: 'Print a simple walk sheet, check plants and soil in person, and record what you actually find.',
      },
    ],
    metaPass: 'Sentinel-2 optical 10 m',
    metaRadar: 'Sentinel-1 radar moisture',
    metaLangs: 'English, मराठी, हिन्दी',
    metaDemo: 'Frontend preview (synthetic sample data)',
  },
  mr: {
    ctaPrimary: 'माझी शेते पहा',
    ctaSecondary: 'उपग्रह तुलना उघडा',
    gatewayCompareTitle: 'उपग्रह तुलना',
    gatewayCompareMeta: 'मागे-पुढे स्लायडर',
    gatewayCompareDesc: 'प्रत्येक शेतावर नैसर्गिक रंग, हिरवळ बदल आणि रडार ओलावा सरकवून पहा.',
    gatewayFarmsTitle: 'जतन केलेली शेते',
    gatewayFarmsDesc: (count, acres) => `${count} शेते (एकूण ${acres} एकर). इतिहास व भेटींची नोंद पहा.`,
    gatewayAlertsTitle: 'उघड्या सूचना',
    gatewayAlertsDesc: open =>
      open > 0
        ? `${open} पाहणी सूचना बाकी आहेत, ७ दिवसांच्या हवामानासह.`
        : 'सर्व सूचना तपासल्या आहेत. ७ दिवसांचे हवामान पहा.',
    compareMoreText: 'सर्व शेते बदलून पहा आणि संपूर्ण उपग्रह तारीख यादी तपासा.',
    compareMoreBtn: 'पूर्ण तुलना उघडा',
    workflowSteps: [
      {
        title: 'एकदाच तुमची सीमा आखा',
        body: 'सर्वेक्षण ग्रिडवर शेताचे कोपरे निवडा. क्षेत्रफळ तात्काळ एकर आणि हेक्टरमध्ये मोजले जाते.',
      },
      {
        title: 'तारखांनुसार उपग्रह प्रतिमांची तुलना करा',
        body: 'नवीन स्वच्छ प्रतिमा आल्यावर नैसर्गिक रंग, हिरवळ बदल आणि रडार ओलावा सहज पहा.',
      },
      {
        title: 'थेट निवडलेल्या भागात पाहणी करा',
        body: 'साधी यादी प्रिंट करा, प्रत्यक्ष पाने व ओलावा तपासा आणि तुमचे निरीक्षण स्वतंत्रपणे नोंदवा.',
      },
    ],
    metaPass: 'Sentinel-2 ऑप्टिकल 10 मी',
    metaRadar: 'Sentinel-1 रडार ओलावा',
    metaLangs: 'English, मराठी, हिन्दी',
    metaDemo: 'फ्रंटएंड पूर्वावलोकन (नमुना डेटा)',
  },
  hi: {
    ctaPrimary: 'मेरे खेत देखें',
    ctaSecondary: 'सैटेलाइट तुलना खोलें',
    gatewayCompareTitle: 'सैटेलाइट तुलना',
    gatewayCompareMeta: 'स्लाइडर दृश्य',
    gatewayCompareDesc: 'हर खेत पर प्राकृतिक रंग, हरियाली बदलाव और रडार नमी खिसकाकर देखें।',
    gatewayFarmsTitle: 'सहेजे गए खेत',
    gatewayFarmsDesc: (count, acres) => `${count} खेत (कुल ${acres} एकड़)। इतिहास और दौरे देखें।`,
    gatewayAlertsTitle: 'खुले अलर्ट',
    gatewayAlertsDesc: open =>
      open > 0
        ? `${open} जाँच संकेत अभी बाकी हैं, 7 दिन के मौसम के साथ।`
        : 'सभी जाँच संकेत देखे जा चुके हैं। 7 दिन का मौसम देखें।',
    compareMoreText: 'हर खेत बदलकर देखें और पूरी सैटेलाइट पास तालिका पढ़ें।',
    compareMoreBtn: 'पूरी तुलना खोलें',
    workflowSteps: [
      {
        title: 'एक बार अपने खेत की सीमा बनाएँ',
        body: 'सर्वे ग्रिड पर खेत के कोने चुनें। क्षेत्रफल तुरंत एकड़ और हेक्टेयर में निकलता है।',
      },
      {
        title: 'तारीखों के अनुसार दृश्यों की तुलना करें',
        body: 'नया साफ़ दृश्य मिलते ही प्राकृतिक रंग, हरियाली बदलाव और रडार नमी देखें।',
      },
      {
        title: 'सीधे चिह्नित कतार पर जाएँ',
        body: 'सादा वॉक शीट प्रिंट करें, पौधों और मिट्टी को प्रत्यक्ष देखें और अपना निरीक्षण दर्ज करें।',
      },
    ],
    metaPass: 'Sentinel-2 ऑप्टिकल 10 मी',
    metaRadar: 'Sentinel-1 रडार नमी',
    metaLangs: 'English, मराठी, हिन्दी',
    metaDemo: 'फ़्रंटएंड पूर्वावलोकन (नमूना डेटा)',
  },
}

export default function HomePage() {
  const { lang, farms, unreadAlertCount } = useAtlas()
  const rootRef = useRef<HTMLDivElement>(null)
  const copy = SITE_COPY[lang]
  const hc = HOME_COPY[lang]
  const totalAcres = farms.reduce((sum, f) => sum + f.acres, 0).toFixed(1)

  useEffect(() => {
    document.title = `${copy.brand} — Field Atlas`
  }, [copy.brand])

  useLayoutEffect(() => {
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (prefersReduced) return

    const ctx = gsap.context(() => {
      gsap.to('.hero-media img', {
        yPercent: 10,
        scale: 1.07,
        ease: 'none',
        scrollTrigger: {
          trigger: '.hero-section',
          start: 'top top',
          end: 'bottom top',
          scrub: true,
        },
      })

      gsap.from('.hero-stagger', {
        y: 26,
        opacity: 0,
        duration: 0.72,
        stagger: 0.1,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      })

      gsap.from('.workflow-step', {
        y: 20,
        duration: 0.62,
        stagger: 0.12,
        ease: 'power2.out',
        clearProps: 'transform',
        scrollTrigger: {
          trigger: '.workflow-steps',
          start: 'top 92%',
          once: true,
        },
      })

      gsap.from('.truth-quote', {
        y: 22,
        duration: 0.68,
        ease: 'power2.out',
        clearProps: 'transform',
        scrollTrigger: {
          trigger: '.truth-band',
          start: 'top 92%',
          once: true,
        },
      })
    }, rootRef)

    return () => ctx.revert()
  }, [])

  return (
    <div ref={rootRef}>
      {/* Band 1: Full-Bleed Photographic Hero */}
      <section className="hero-section">
        <div className="hero-media">
          <img
            src={heroAerial}
            alt="Top-down golden morning aerial view of patchwork green crop fields and dark tilled soil in Maharashtra"
            width={1600}
            height={900}
          />
        </div>
        <div className="hero-scrim" aria-hidden="true" />

        <div className="hero-inner">
          <h1 className="hero-title hero-stagger">{copy.heroTitle}</h1>
          <p className="hero-lead hero-stagger">{copy.heroLead}</p>
          <div className="hero-actions hero-stagger">
            <Link className="btn-primary" to="/farms">
              {hc.ctaPrimary}
            </Link>
            <Link className="btn-ghost-light" to="/compare">
              {hc.ctaSecondary}
            </Link>
          </div>
        </div>

        <div className="hero-meta-bar">
          <span>{hc.metaPass}</span>
          <span>{hc.metaRadar}</span>
          <span>{hc.metaLangs}</span>
          <span>{hc.metaDemo}</span>
        </div>
      </section>

      {/* Band 2: 3-Cell Editorial Gateway Strip */}
      <section aria-label="Workspace routes">
        <div className="gateway-strip">
          <Link className="gateway-cell" to="/compare">
            <span className="gateway-meta">
              {hc.gatewayCompareMeta} <ArrowRight size={14} aria-hidden="true" />
            </span>
            <strong>{hc.gatewayCompareTitle}</strong>
            <span>{hc.gatewayCompareDesc}</span>
          </Link>

          <Link className="gateway-cell" to="/farms">
            <span className="gateway-meta tone-moss">
              {farms.length} saved <ArrowRight size={14} aria-hidden="true" />
            </span>
            <strong>{hc.gatewayFarmsTitle}</strong>
            <span>{hc.gatewayFarmsDesc(farms.length, totalAcres)}</span>
          </Link>

          <Link className="gateway-cell" to="/alerts">
            <span className="gateway-meta tone-river">
              {unreadAlertCount} open <ArrowRight size={14} aria-hidden="true" />
            </span>
            <strong>{hc.gatewayAlertsTitle}</strong>
            <span>{hc.gatewayAlertsDesc(unreadAlertCount)}</span>
          </Link>
        </div>
      </section>

      {/* Band 3: Featured Nadir Wipe Comparison */}
      <section id="compare" className="atlas-band">
        <div className="atlas-container">
          <div className="section-head">
            <h2>{copy.compareHeading}</h2>
            <p>{copy.compareLead}</p>
          </div>
          <OrbitalCompare farm={HOME_SHOWCASE_FARM} lang={lang} />
          <div className="home-compare-cta">
            <p>{hc.compareMoreText}</p>
            <Link className="btn-outline" to="/compare">
              {hc.compareMoreBtn} <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      {/* Band 4: Documentary Split Workflow */}
      <section id="workflow" className="atlas-band atlas-band-alt">
        <div className="atlas-container">
          <div className="section-head">
            <h2>{copy.workflowHeading}</h2>
          </div>
          <div className="story-split">
            <div className="story-photo-stack">
              <div className="story-photo-frame story-photo-main">
                <img
                  src={farmerWalk}
                  alt="Farmer walking along a sunlit path between lush crop rows in Maharashtra during morning mist"
                  width={1280}
                  height={720}
                />
              </div>
              <div className="story-photo-frame story-photo-sub">
                <img
                  src={leafMacro}
                  alt="Macro close-up of healthy cotton and soybean leaves covered in morning dew droplets"
                  width={1024}
                  height={768}
                />
              </div>
            </div>

            <div className="workflow-steps">
              {hc.workflowSteps.map((step, i) => (
                <div key={step.title} className="workflow-step">
                  <span className="step-num">{i + 1}</span>
                  <div>
                    <h3>{step.title}</h3>
                    <p>{step.body}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Band 5: Deep Soil Ground-Truth Statement */}
      <section className="atlas-band atlas-band-soil truth-band">
        <div className="atlas-container">
          <p className="truth-quote">{copy.truthHeading}</p>
          <p className="truth-body">{copy.truthBody}</p>
        </div>
      </section>
    </div>
  )
}
