# Introductory Statistics: study notes

These notes are a sample written from scratch for Online Exam Gym. They cover six ideas that
introductory statistics courses usually teach early. They are deliberately short: the point is to show
how a page of your own notes becomes a bank of practice questions.

## Sampling

A **population** is the whole group you want to learn about. A **sample** is the part of it you actually
measure. A **parameter** describes the population (for example, the true share of all households that own
a bicycle). A **statistic** describes the sample (the share of the 400 households you surveyed). We use
statistics to estimate parameters.

The key property of a good sample is not its size but **how it was chosen**. In a **simple random sample**,
every member of the population has the same chance of being picked, and every group of the same size is
equally likely. Randomness is what lets us treat the sample as a fair miniature of the population and
put a number on how wrong we might be.

Other designs:

- A **stratified sample** splits the population into groups (strata) that differ in ways that matter, then
  samples randomly within each. It guarantees each group is represented and usually gives more precise
  estimates than a simple random sample of the same size.
- A **cluster sample** randomly picks whole groups (for example, whole schools) and measures everyone in
  them. It is cheaper but usually less precise, because people in the same cluster tend to be alike.
- A **convenience sample** uses whoever is easy to reach. It is cheap and fast and cannot be trusted to
  represent anyone beyond itself.

**Sampling variability.** Two random samples from the same population give different statistics. This
is not a mistake; it is chance. The spread of a statistic across many possible samples is its **sampling
distribution**, and its standard deviation is the **standard error**. For a sample mean, the standard
error is σ/√n, where σ is the population standard deviation and n the sample size. For a sample
proportion p̂, the standard error is √(p(1 − p)/n).

Two consequences matter in practice:

1. Precision grows with the **square root** of the sample size. To halve the standard error you need
   **four times** as many observations.
2. For a population much larger than the sample, precision depends on the sample size, **not** on the
   population size. A random sample of 1,000 people tells you about as much about a country of 300
   million as about a city of 3 million.

The **central limit theorem** says that for large enough samples, the sampling distribution of the mean
is approximately normal, whatever the shape of the population. This is why so many methods below use
the normal distribution.

## Bias

**Bias** is a systematic error: a tendency to miss the truth in the same direction, sample after sample.
Sampling variability shrinks as the sample grows; bias does not. A biased method with a huge sample gives
a precise estimate of the wrong number.

Common sources:

- **Selection bias**: the way units enter the sample is related to what you are measuring. Surveying
  gym members about exercise habits overstates how much the general public exercises.
- **Nonresponse bias**: the people who answer differ from those who do not. If busy people ignore a
  survey about free time, the results overstate free time. A low response rate is a warning sign, not
  proof of bias; what matters is whether responding is related to the answer.
- **Voluntary response bias**: people choose themselves into the sample (online polls, call-in shows).
  Strong opinions are overrepresented.
- **Survivorship bias**: you only see the units that survived some filter. Studying only firms still in
  business makes the typical firm look more successful than it was.
- **Measurement (response) bias**: the question or the instrument pushes answers one way. Leading
  wording ("Don't you agree that...") and questions about embarrassing behavior both distort answers.

The cure for bias is in the **design**, not the arithmetic: random selection, follow-up of
nonrespondents, neutral wording. A larger sample does not fix a biased design.

## Confidence intervals

A point estimate alone hides its uncertainty. A **confidence interval** gives a range of plausible values
for the parameter:

estimate ± (critical value) × (standard error)

For a mean with a large sample, a 95% interval is x̄ ± 1.96 × s/√n, where s is the sample standard
deviation. For a proportion, it is p̂ ± 1.96 × √(p̂(1 − p̂)/n). The term after the ± is the **margin of
error**.

**What "95% confidence" means.** The *method* captures the true parameter in 95% of samples. If you
repeated the study many times and built an interval each time, about 95% of those intervals would
contain the true value. For any one interval already computed, the parameter is either in it or not; the
95% describes the long-run reliability of the procedure, not a probability about this particular
interval. It also does **not** mean that 95% of individual observations fall in the interval: the
interval is about the mean (or proportion), and individuals vary far more.

What changes the width:

- **Higher confidence** (99% instead of 95%) means a larger critical value (about 2.58 instead of 1.96)
  and a **wider** interval. You buy more confidence with less precision.
- **Larger samples** make the interval **narrower**, in proportion to 1/√n.
- **More variable data** (larger s) make it **wider**.

A margin of error covers **sampling variability only**. It says nothing about bias. A poll with a 3-point
margin of error and a badly biased sample can be off by far more than 3 points.

Worked example: a random sample of 400 commuters has a mean commute of 32 minutes with a standard
deviation of 10 minutes. The standard error is 10/√400 = 0.5 minutes, so the 95% interval is
32 ± 1.96 × 0.5, or about 31.0 to 33.0 minutes.

## Hypothesis tests

A **hypothesis test** asks whether the data are surprising if a default claim, the **null hypothesis**
(H₀), were true. The **alternative hypothesis** (H₁) is what you would conclude instead. For example, H₀:
a new checkout design does not change the average purchase; H₁: it does.

The **test statistic** measures how far the data are from what H₀ predicts, in standard-error units. For
a mean: z = (x̄ − μ₀) / (s/√n).

The **p-value** is the probability, **assuming H₀ is true**, of getting data at least as extreme as what
was observed. A small p-value means the data would be unusual if H₀ were true.

What the p-value is **not**:

- It is **not** the probability that H₀ is true.
- It is **not** the probability that the result happened "by chance."
- 1 − p is **not** the probability that H₁ is true.

**Decisions.** Choose a significance level α (often 0.05) before looking at the data. If p ≤ α, reject
H₀; otherwise, fail to reject it. "Fail to reject" is not "accept": absence of evidence is not evidence
of absence, especially with small samples.

**Two kinds of error.** A **Type I error** rejects a true H₀ (a false alarm); its probability is α. A
**Type II error** fails to reject a false H₀ (a miss). The **power** of a test, 1 − P(Type II error), is the
chance of detecting an effect that is really there. Power rises with sample size, with the size of the
true effect, and with α. Lowering α to avoid false alarms costs power.

**Statistical versus practical significance.** With a very large sample, a tiny and unimportant effect
can produce a very small p-value. Always report the **size** of the effect, ideally with a confidence
interval, and judge whether it matters.

**Many tests.** Each test at α = 0.05 has a 5% false-alarm rate when H₀ is true. Run twenty independent
tests of true nulls and you expect about one "significant" result by chance. Searching through many
comparisons and reporting only the significant ones (sometimes called p-hacking) makes false findings
likely.

Link to intervals: a two-sided test at α = 0.05 rejects H₀: μ = μ₀ exactly when the 95% confidence
interval excludes μ₀.

Worked example: a sample of 100 orders after a redesign has mean basket size 52 with standard deviation
20; the old average was 48. Then z = (52 − 48)/(20/√100) = 4/2 = 2.0. The two-sided p-value is about
0.046, so at α = 0.05 we reject H₀, narrowly.

## Correlation and causation

The **correlation coefficient** r measures the strength and direction of a **linear** relationship between
two quantitative variables. It runs from −1 to +1; 0 means no linear relationship. It has no units, does
not change if you rescale either variable, and is the same whichever variable you call x.

Cautions:

- r measures only **linear** association. A strong curved relationship can have r near 0.
- r is sensitive to **outliers**: one extreme point can create or hide a correlation.
- r² is the share of the variation in y that a straight-line fit on x accounts for. An r of 0.5 means
  the line accounts for 25% of the variation, not 50%.

**Correlation is not causation.** An association between X and Y can arise because:

1. X causes Y;
2. Y causes X (**reverse causation**): cities with more police may have more crime because crime
   brings police;
3. a third variable drives both (**confounding**): ice cream sales and drownings rise together because
   hot weather increases both;
4. chance, especially when many pairs of variables were searched;
5. how the data were selected (**selection effects**), for example studying only hospital patients.

**Experiments versus observational studies.** In a **randomized controlled experiment**, the researcher
assigns treatments at random. Randomization balances confounders, known and unknown, between the groups
on average, so a difference in outcomes can be attributed to the treatment. In an **observational
study**, people choose their own "treatment" (they smoke or do not, they exercise or do not), so
confounding is always a live explanation. Observational studies can adjust for confounders they
measured, but not for ones they did not.

Ecological correlations, computed from group averages (countries, states), are usually much stronger
than the same relationship among individuals, because averaging removes individual variation. Inferring
individual behavior from group-level correlation is the **ecological fallacy**.

## Base rates

The **base rate** is how common something is before you look at any specific evidence. Ignoring it is
the **base-rate fallacy**, and it is behind many wrong conclusions about tests and screening.

A diagnostic or screening test has:

- **Sensitivity**: P(test positive | condition present), the share of true cases it catches.
- **Specificity**: P(test negative | condition absent), the share of non-cases it correctly clears.
- The **false positive rate** is 1 − specificity.

What a person who tests positive wants is the **positive predictive value (PPV)**: P(condition | positive
test). It depends on the base rate, not just on the test.

Worked example with natural frequencies. A condition affects 1% of a population. A test has 90%
sensitivity and 95% specificity. Picture 10,000 people:

- 100 have the condition; the test flags 90 of them (true positives).
- 9,900 do not; 5% of them, 495, are flagged anyway (false positives).
- Of the 585 positives, only 90 have the condition: PPV = 90/585 ≈ 15%.

A test that sounds accurate gives mostly false alarms when the condition is rare. If the same test is
used where the condition affects 20% of people, 1,800 of 10,000 are true positives and 400 are false
positives, so the PPV rises to 1,800/2,200 ≈ 82%. The higher the base rate, the higher the PPV. Re-testing positives with an independent test
works because the first positive raises the base rate for the second test.

The same reasoning is **Bayes' rule**: P(A | B) = P(B | A) × P(A) / P(B). Confusing P(positive | condition)
with P(condition | positive) is called **confusing the inverse**, and it is the most common base-rate
mistake.

Base rates also matter outside medicine. A fraud filter that flags 2% of honest transactions will, if
fraud is rare, produce far more false alarms than real catches. A "profile" that most offenders match
can still pick out mostly innocent people if most people match it too.

## Reading a claim

Most exam questions in a course like this one hand you a claim and ask whether it holds. A short routine
covers almost all of them:

1. **Who was measured, and how were they chosen?** Random selection from the population the claim is
   about, or a convenience or self-selected group? If the sample is not the population the headline is
   about, the claim does not transfer.
2. **Is the difference bigger than chance?** Look for a margin of error, a confidence interval or a
   p-value. A difference smaller than the margin of error is not evidence of a difference.
3. **Is the effect big enough to matter?** A significant result can be tiny. Ask for the size and its
   interval, in units a reader understands.
4. **What else could explain it?** Reverse causation, confounding, selection, many comparisons. Only a
   randomized experiment rules out confounding by design.
5. **What is the base rate?** A rate of false alarms that sounds small can swamp the true signal when
   the thing being looked for is rare.

A good short answer picks the **one** of these that decides the question, says so first (the verdict),
and then explains the single mechanism that makes it decisive. Listing every possible caveat earns less
than explaining one correctly.

## Summary

- How a sample was chosen matters more than how big it is; size buys precision, design buys
  freedom from bias.
- A confidence interval reports an estimate with its sampling uncertainty; its margin of error ignores
  bias.
- A p-value is about the data given H₀, not about H₀ given the data; report effect sizes too.
- Correlation can come from causation in either direction, confounding, chance or selection; only
  randomization rules out confounding by design.
- Always ask for the base rate before interpreting a positive test or a flag.
