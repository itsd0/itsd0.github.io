# ထိုင်းယာဉ်မောင်း လေ့ကျင့်ခန်း

Static, mobile-first practice site for the public Thai DLT (กรมการขนส่งทางบก) driving-licence written exam question bank. Burmese UI, original Thai stems, 327 questions, sign images, localStorage progress. No backend.

**Live site:** https://itsd0.github.io/

## Usage

- Mock exam: 50 questions sampled across all 11 topics, 60-minute timer, pass mark 45/50.
- Practice by topic, review previously missed questions, and browse past scores.
- Practice mode shows the correct answer and a Burmese explanation immediately.
- Exam mode hides answers until you submit (or the timer ends). An in-progress exam is saved in `localStorage`.

## Data

Questions, translations, answers, and explanations come from the public safedrivedlt.com bank as compiled in [Rawgeek/thai-driving-test](https://github.com/Rawgeek/thai-driving-test), plus Burmese translations prepared for the study PDF.

Sign images that are not stored in this repo fall back to the public Rawgeek image bank via jsDelivr. Fonts load from Google Fonts.

This is a study aid, not an official DLT exam paper. Laws and penalties can change.

Source for this deployment: the `itsd0/edriver-practice` repository and `/workspace/edriver-site/`.
