// HatuaAI caregiver home-activity & safe positioning guidance (English & Kiswahili).
// SPDX-License-Identifier: MIT
//
// Grounded in WHO/UNICEF Care for Child Development (CCD) play/communication
// principles and standard paediatric physiotherapy safety rules.
// IMPORTANT: Never instructs a caregiver to force a stiff joint. All exercises
// are active, playful, pain-free movements while awaiting follow-up.

import { correctedAgeMonths } from "./screening.js";

export const SAFETY_NOTICE = {
  en: "Safety first: Keep every activity playful and gentle. NEVER force a stiff arm or leg straight, and stop immediately if the child cries in pain, turns blue, or has a fit/seizure.",
  sw: "Usalama kwanza: Fanya kila zoezi kuwa mchezo wa upole. USILAZIMISHE mkono au mguu mgumu kunyooka, na acha mara moja mtoto akilia kwa maumivu au akipata degedege.",
};

const AGE_BAND_PLANS = [
  {
    maxMonths: 6,
    band: { en: "0–6 months", sw: "Miezi 0–6" },
    activities: [
      {
        title: { en: "Supervised tummy time (3–5 min, 3× daily)", sw: "Kulala kifudifudi akisimamiwa (dakika 3–5, mara 3 kwa siku)" },
        detail: {
          en: "Place the baby awake on a clean mat with a colourful cloth or rattle in front so they lift their head and push gently through both arms.",
          sw: "Mlaze mtoto akiwa macho kwenye mkeka safi na uweke kitambaa cha rangi au kichezeo mbele yake iliainue kichwa na kujisukuma kwa mikono yote miwili.",
        },
      },
      {
        title: { en: "Two-handed midline reaching", sw: "Kufikia kichezeo kwa mikono yote miwili katikati" },
        detail: {
          en: "While baby lies on their back, hold a soft object above the chest so both left and right hands come together to touch and grasp it.",
          sw: "Mtoto akiwa amelala chali, shikilia kitu laini juu ya kifua ili mikono ya kushoto na kulia ikutane kukishika.",
        },
      },
      {
        title: { en: "Playful kicking game", sw: "Mchezo wa kurusha miguu kwa furaha" },
        detail: {
          en: "Tickle both feet gently or hold a soft cloth near the feet to encourage free, alternating kicking of both legs.",
          sw: "Gusa nyayo zote mbili kwa upole au weka kitambaa laini karibu na miguu ili kumhimiza arushe miguu yote miwili kwa zamu.",
        },
      },
    ],
  },
  {
    maxMonths: 12,
    band: { en: "6–12 months", sw: "Miezi 6–12" },
    activities: [
      {
        title: { en: "Supported sitting & reaching both ways", sw: "Kuketi na kufikia pande zote mbili" },
        detail: {
          en: "Support the hips (or use a rolled cloth around the pelvis) and offer a cup or spoon slightly to the left, then to the right, encouraging both sides equally.",
          sw: "Mshikilie kwenye nyonga (au tumia kitambaa kilichokunjwa) na umpe kikombe au kijiko upande wa kushoto kisha kulia ili atumie pande zote sawa.",
        },
      },
      {
        title: { en: "Rolling & floor exploration", sw: "Kujigeuza na kucheza sakafuni" },
        detail: {
          en: "Place a favourite safe household item just out of reach on a clean mat to encourage rolling, pivoting, and weight-bearing on open hands.",
          sw: "Weka kitu salama anachokipenda mbali kidogo kwenye mkeka safi ili kumhimiza ajigeuze na kujitegemeza kwa viganja vilivyofunguka.",
        },
      },
      {
        title: { en: "Gentle bath-time warm movement", sw: "Mwendo wa upole wakati wa kuoga kwa maji ya uvuguvugu" },
        detail: {
          en: "During warm bath time, encourage the child to splash with both hands and kick both legs freely without pulling on joints.",
          sw: "Wakati wa kuoga kwa maji ya uvuguvugu, mhimize mtoto kupiga maji kwa mikono na miguu yote miwili bila kuvuta viungo kwa nguvu.",
        },
      },
    ],
  },
  {
    maxMonths: 24,
    band: { en: "12–24 months", sw: "Miezi 12–24" },
    activities: [
      {
        title: { en: "Cruising along stable furniture", sw: "Kusimama na kutembea akishikilia kiti imara" },
        detail: {
          en: "Place toys along a low, stable bench so the child practices standing up and stepping sideways to both the left and the right.",
          sw: "Weka vichezeo juu ya benchi fupi imara ili mtoto afanye mazoezi ya kusimama na kupiga hatua kwenda kushoto na kulia.",
        },
      },
      {
        title: { en: "Squat-to-stand treasure game", sw: "Mchezo wa kuchuchumaa na kusimama" },
        detail: {
          en: "Encourage the child to pick lightweight objects from the mat and place them into a bucket at chest height, bending and straightening both knees.",
          sw: "Mhimize mtoto kuokota vitu vyepesi mkekani na kuvitia ndani ya ndoo iliyo usawa wa kifua ili kukunja na kunyoosha magoti yote.",
        },
      },
      {
        title: { en: "Two-hand ball roll or clap", sw: "Kubiringisha mpira kwa mikono miwili" },
        detail: {
          en: "Sit facing the child and roll a soft ball back and forth, encouraging open palms and active straightening of both elbows.",
          sw: "Keti mkielekeana na mbiringishiane mpira laini, ukimhimiza kufungua viganja na kunyoosha viwiko vyote viwili.",
        },
      },
    ],
  },
  {
    maxMonths: Infinity,
    band: { en: "2–5 years", sw: "Miaka 2–5" },
    activities: [
      {
        title: { en: "Obstacle & stepping play", sw: "Mchezo wa kupiga hatua na kuruka vizuizi vidogo" },
        detail: {
          en: "Lay rolled cloths on the ground for the child to step over slowly, encouraging heel-to-toe stepping and balance.",
          sw: "Weka vitambaa vilivyokunjwa chini ili mtoto avuke taratibu, akifanya mazoezi ya kuweka kisigino chini na kusawazisha mwili.",
        },
      },
      {
        title: { en: "Overhead reach & throw", sw: "Kufikia juu na kurusha mpira laini" },
        detail: {
          en: "Play catching or reaching for bubbles/leaves above head height using both arms so shoulders and elbows move through a full comfortable arc.",
          sw: "Chezeni kudaka mpira laini au kufikia juu ya kichwa kwa mikono yote miwili ili mabega na viwiko vinyooke vizuri bila maumivu.",
        },
      },
      {
        title: { en: "Inclusive daily participation", sw: "Kumshirikisha katika michezo na shughuli za kila siku" },
        detail: {
          en: "Include the child in family songs, storytelling, and peer play; ensure comfortable seated posture with both feet supported flat.",
          sw: "Mshirikishe mtoto kwenye nyimbo, hadithi na michezo na watoto wenzake; hakikisha anaketi vizuri huku nyayo zote zikiwa zimetulia chini.",
        },
      },
    ],
  },
];

/**
 * Generate a tailored caregiver home-activity & positioning plan based on age
 * and screening findings.
 */
export function buildCaregiverPlan({ ageMonths = 12, gestationWeeks = null, tier = "GREEN", reasons = [] } = {}) {
  const effAge = correctedAgeMonths(ageMonths, gestationWeeks);
  const planBand = AGE_BAND_PLANS.find((b) => effAge <= b.maxMonths) || AGE_BAND_PLANS[AGE_BAND_PLANS.length - 1];
  const codes = reasons.map((r) => r.code || "");

  const targeted = [];
  if (codes.some((c) => c.startsWith("asymmetry") || c === "flag:oneSide")) {
    targeted.push({
      title: { en: "Encourage the less-used side gently", sw: "Himiza upande unaotumika kidogo kwa upole" },
      detail: {
        en: "Offer toys, spoons, and voice interaction toward the side the child uses less, without tying down or restraining the stronger limb.",
        sw: "Mpe vichezeo na zungumza naye kutokea upande anaoutumia kidogo, bila kuufunga mkono au mguu wenye nguvu zaidi.",
      },
    });
  }
  if (codes.some((c) => c.startsWith("limited_extension") || c === "flag:stiffness")) {
    targeted.push({
      title: { en: "Comfort positioning & warm active play (never force)", sw: "Mkao mzuri na michezo ya kunyoosha bila kulazimisha" },
      detail: {
        en: "Avoid leaving limbs tightly curled in one position for hours. Vary resting positions with soft rolled cloths and encourage the child to reach/kick actively — wait for a physiotherapist to teach any passive stretches.",
        sw: "Epuka kumwacha mtoto katika mkao mmoja wa kujikunja kwa saa nyingi. Badilisha mkao kwa vitambaa laini na mhimize anyooshe mwenyewe akicheza — subiri mtaalamu wa fiziotherapia akufundishe mazoezi maalum.",
      },
    });
  }

  return {
    tier,
    assessedAgeMonths: effAge,
    ageBand: planBand.band,
    safetyNotice: SAFETY_NOTICE,
    activities: [...targeted, ...planBand.activities],
    followUpMessage:
      tier === "RED"
        ? {
            en: "Attend the physiotherapy / paediatric clinic within 2 weeks. Use these gentle play ideas only if comfortable while waiting for your appointment.",
            sw: "Fika kliniki ya fiziotherapia au watoto ndani ya wiki 2. Tumia michezo hii ya upole tu ikiwa haimletei mtoto maumivu ukisubiri miadi.",
          }
        : tier === "AMBER"
        ? {
            en: "Practice these playful activities for 10–15 minutes daily. Your Community Health Promoter will re-screen in 4 weeks (seek care sooner if worried).",
            sw: "Fanya michezo hii kwa dakika 10–15 kila siku. Mhudumu wako wa Afya ya Jamii atampima tena baada ya wiki 4 (enda kliniki mapema ukiwa na wasiwasi).",
          }
        : {
            en: "Continue daily play, talking, and singing with your child, and attend routine growth and immunization visits.",
            sw: "Endelea kucheza, kuzungumza na kuimba na mtoto wako kila siku, na hudhuria kliniki ya kawaida ya ukuaji na chanjo.",
          },
  };
}
