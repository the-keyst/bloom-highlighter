# Synthetic customer support ticket

## Issue summary
Lorem ipsum placeholder: a user reports that the saved export is missing the final item after reconnecting.

## Observed behavior
The issue appears after a network interruption. The customer can still open the previous export.

## Evidence
The supplied log shows a retry immediately before the final item is omitted.

## Risk
The risk is that repeated retries could create a second partial export.

## Next steps
- Ask the customer for the application version.
- Reproduce the retry sequence and attach the test result.
