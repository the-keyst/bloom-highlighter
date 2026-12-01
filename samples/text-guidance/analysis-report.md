# Synthetic analysis report

## Executive summary
Lorem ipsum placeholder: this report compares two scheduling policies for a small test workload.

## Method
The test ran both policies against the same 40 generated requests and measured completion time.

## Findings
The measured median was 12 ms for policy A and 15 ms for policy B. The source data is the local test run.

## Limitations and risks
The result does not cover network delay, so applying it to remote workloads is a risk.

## Recommended actions
- Repeat the test with a larger workload.
- Record memory use before choosing a default.
