import type { TextKey } from "./data";

type Mapping = Readonly<Record<string, TextKey | null>>;

// A mapping is a proxy annotation. Many research techniques say too little about Fedo's definition.
export const semeval2020: Mapping = {
  "Appeal_to_Authority": null, // A cited authority need not be political or unsupported.
  "Appeal_to_fear-prejudice": "fear_framing", // The fear component explicitly invokes a threat.
  "Bandwagon,Reductio_ad_hitlerum": null, // The merged label cannot distinguish popularity from analogy.
  "Black-and-White_Fallacy": null, // A forced choice does not necessarily divide people into camps.
  "Causal_Oversimplification": null, // A simple causal explanation need not blame a group.
  "Doubt": null, // Scepticism alone does not allege suppression.
  "Exaggeration,Minimisation": "sensationalism", // Exaggeration overlaps with hyperbole; minimisation is a weaker proxy.
  "Flag-Waving": null, // An appeal to identity does not require an opponent.
  "Loaded_Language": null, // Emotional valence alone does not distinguish anger from fear.
  "Name_Calling,Labeling": "personal_attack", // A derogatory label approximates an insult; the target may be a group.
  "Repetition": null, // Repeated wording alone is not a Fedo signal.
  "Slogans": null, // Slogans can serve political, commercial or other purposes.
  "Thought-terminating_Cliches": null, // Shutting down debate need not involve urgency.
  "Whataboutism,Straw_Men,Red_Herring": null, // Diversion and misrepresentation have no matching signal.
};

export const semeval2023: Mapping = {
  "Appeal_to_Authority": null, // Authority is not itself a persuasion signal in Fedo.
  "Appeal_to_Fear-Prejudice": "fear_framing", // A threat appeal overlaps with fear framing.
  "Appeal_to_Hypocrisy": null, // Pointing out inconsistency may address an argument.
  "Appeal_to_Popularity": null, // Popularity does not imply a request for engagement.
  "Appeal_to_Time": "urgency_language", // A time appeal pressures the reader to act.
  "Appeal_to_Values": null, // Shared values do not require opposing groups.
  "Causal_Oversimplification": null, // A named cause need not be a scapegoat.
  "Consequential_Oversimplification": null, // Simplifying a consequence need not evoke fear.
  "Conversation_Killer": null, // Ending a discussion is a separate technique.
  "Doubt": null, // Expressing doubt need not allege a conspiracy.
  "Exaggeration-Minimisation": "sensationalism", // Hyperbole is the overlap; minimisation can differ.
  "False_Dilemma-No_Choice": null, // A false choice can be entirely impersonal.
  "Flag_Waving": null, // Group pride alone does not establish an out-group.
  "Guilt_by_Association": null, // Association is distinct from assigning collective blame.
  "Loaded_Language": null, // Valence and target are unspecified.
  "Name_Calling-Labeling": "personal_attack", // Insulting names overlap, subject to target differences.
  "Obfuscation-Vagueness-Confusion": null, // Vagueness does not establish generic AI-like style.
  "Questioning_the_Reputation": null, // Challenging credentials can be substantive.
  "Red_Herring": null, // Distraction has no dedicated Fedo signal.
  "Repetition": null, // Repetition does not identify a particular technique here.
  "Slogans": null, // Purpose cannot be inferred from slogan form.
  "Straw_Man": null, // Distorting an argument need not attack a person.
  "Whataboutism": null, // Deflection is outside Fedo's signal set.
};

export const semeval2024: Mapping = {
  "Appeal to authority": null, // An appeal can even name a legitimate source.
  "Appeal to fear/prejudice": "fear_framing", // Fear appeals invoke threatened harm.
  "Appeal to (Strong) Emotions": null, // Emotion is not necessarily fear or anger.
  "Bandwagon": null, // Following the crowd need not solicit likes.
  "Black-and-white Fallacy/Dictatorship": null, // A forced choice need not posit group conflict.
  "Causal Oversimplification": null, // A simplified cause can be inanimate.
  "Doubt": null, // Scepticism alone does not allege concealment.
  "Exaggeration/Minimisation": "sensationalism", // Exaggeration overlaps with sensational wording.
  "Flag-waving": null, // Identity alone does not establish an enemy.
  "Glittering generalities (Virtue)": null, // Value words alone do not establish formulaic style.
  "Loaded Language": null, // The particular emotion remains unspecified.
  "Name calling/Labeling": "personal_attack", // A disparaging label is a proxy for an insult.
  "Obfuscation, Intentional vagueness, Confusion": null, // Unclear wording need not be mass-produced.
  "Red Herring": null, // Distraction does not map to a signal.
  "Presenting Irrelevant Data (Red Herring)": null, // Long-form name for the same diversion.
  "Reductio ad hitlerum": null, // Historical comparison need not divide groups.
  "Repetition": null, // Repetition has no dedicated signal.
  "Slogans": null, // No target or topic can be inferred from form.
  "Smears": "personal_attack", // A smear discredits its target, sometimes a group rather than a person.
  "Straw Man": null, // Misrepresenting an argument is distinct from insult.
  "Misrepresentation of Someone's Position (Straw Man)": null, // Expanded label for the same argument distortion.
  "Thought-terminating cliché": null, // A cliché suppressing discussion is not a time appeal.
  "Transfer": null, // Association can be visual and has no dedicated text signal.
  "Whataboutism": null, // Changing the subject has no matching signal.
};

const normalize = (s: string) => s.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]/g, "");
export function mapTechnique(mapping: Mapping, name: string) {
  const match = Object.keys(mapping).find(k => normalize(k) === normalize(name));
  if (!match) throw new Error("Unknown technique: " + name);
  return mapping[match] ?? null;
}
