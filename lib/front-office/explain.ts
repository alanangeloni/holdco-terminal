import type { Rating, Subject } from "./types"
import { SUB_SCORE_KEYS, SUB_SCORE_LABEL, SUB_SCORE_NOTE } from "./types"
import { profileFor } from "./roles"

/**
 * Why a card reads what it reads.
 *
 * A rating is only useful if a reader can see how it was arrived at, so every
 * sub-score carries its weight under the seat's profile and a plain sentence about
 * what moved it. The explanation is derived from the rating itself — never from a
 * second calculation — so the words and the number can never disagree.
 */

export interface SubScoreLine {
  key: (typeof SUB_SCORE_KEYS)[number]
  label: string
  note: string
  score: number
  weight: number
  /** Score × weight, so the six lines add up to the weighted total. */
  contribution: number
}

export function subScoreBreakdown(subject: Subject, rating: Rating): SubScoreLine[] {
  const profile = profileFor(subject.profile)
  return SUB_SCORE_KEYS.map((key) => ({
    key,
    label: SUB_SCORE_LABEL[key],
    note: SUB_SCORE_NOTE[key],
    score: rating.subScores[key],
    weight: profile.weights[key],
    contribution: Math.round(rating.subScores[key] * profile.weights[key] * 10) / 10,
  }))
}

/** The two strongest readings and the weakest, which is what a card leads with. */
export function strengths(subject: Subject, rating: Rating) {
  const lines = subScoreBreakdown(subject, rating).sort((left, right) => right.score - left.score)
  return { top: lines.slice(0, 2), weak: lines[lines.length - 1] }
}

/**
 * One sentence a reader can act on, built from the readings rather than written by
 * hand per seat, so it stays true when the events change.
 */
export function verdict(subject: Subject, rating: Rating): string {
  const profile = profileFor(subject.profile)
  const { top, weak } = strengths(subject, rating)
  const form = rating.form
  const lead =
    form === "hot-streak"
      ? `${subject.name} is carrying a full book and converting it.`
      : form === "underutilized"
        ? `${subject.name} is producing well on a light book, so the seat has room.`
        : form === "in-a-rut"
          ? `${subject.name} is carrying a heavy book that is not converting.`
          : `${subject.name} is on a light book and a light conversion.`
  const strength = `${top[0].label.toLowerCase()} at ${Math.round(top[0].score)} is the strongest reading`
  const drag = `${weak.label.toLowerCase()} at ${Math.round(weak.score)} is the drag`
  return `${lead} ${strength}, and ${drag}, against a ${profile.label.toLowerCase()} profile.`
}
