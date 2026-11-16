# Bridget's edit path for a BettyOS page

## Purpose

Bridget is an active member of the organization and has an `edit` grant on a published BettyOS page.
She can change the page layout and text. The page reads data with its owner's access, so Bridget's edit grant does not give her authority over that data.

## Granting page edit access

The page owner, or an Owner or Admin acting as themselves, opens the page's **Share** dialog.
They add Bridget and choose **Can edit** (`edit`).
Bridget must already be an active member of this organization.
Inviting her is a separate step for the user and is outside this guide.

Do not choose **Can edit, including data** (`edit_data`) for Bridget.
That grant is a standing consent to her republishes, including query changes.
Only the owner, or an Owner or Admin acting as themselves, may grant it.

## What Bridget can do

- Republish new layout, HTML, or text while keeping the same data queries.
- Those unchanged queries are auto-consented when the owner's consent still holds, so the audience gets the new page and its data still resolves.
- Narrow who can open the page in the Share dialog.
- Choose **Stop sharing data** in the viewer to withdraw consent; the audience keeps the page but loses its data until consent returns.
- Ask to widen sharing. This files an `audience` request; no visibility or grant changes until the owner approves it.

## What Bridget cannot do

- Confirm data or consent for the owner.
- Widen visibility or add grants herself. Those attempts become requests and do not change access.
- Grant `edit_data`, change the page owner, or turn on **Share new versions automatically**.
- Publish a changed query when the owner cannot read a table that query reaches.
- Use a personless run to change a bound page. Such a run can republish only unchanged bytes and queries.

## If a republish changes data

A changed binding includes a changed query, field, filter, order, limit, linked table, or a new binding.
Bridget's version starts as `pending`.
The platform files a `version` share request for the owner.
The audience keeps the earlier version until the owner decides.

The owner opens **Review data change** for the pending version, then chooses **Approve** or **Decline**.
Approving confirms that version's data.
Declining keeps the audience on the earlier version.

## What Bridget sees while it waits

As an editor, Bridget sees the latest version, including the pending version.
She sees its data only while the owner's consent to that version holds.
If consent does not hold, its bindings are `unavailable` with reason `awaiting_consent`.
The audience continues to see the newest version it can open whose data consent still holds.

## Enforcement in code

- `consent_for` and `may_grant_edit_data`: `backend/app/services/artifact_consent.py`
- `publish_with` and `_append_version`: `backend/app/services/artifact.py`
- `on_new_version` and `widens`: `backend/app/services/artifact_requests.py`
- `request_share_with`: `backend/app/services/artifact.py`

These names exist on the rebased branch. `consent_for` compares the query fingerprint with prior owner consent; `may_grant_edit_data` limits who can grant the standing data consent.
`publish_with` checks the page and binding access, while `_append_version` records the new version and calls `on_new_version`.
`on_new_version` files the version request when a changed version is pending; `widens` detects access increases.
`request_share_with` files an `audience` request for a run's person instead of widening access itself.

## Integration tests

- `test_edit_grantee_republish_with_new_layout_and_text_keeps_data`
- `test_edit_grantee_republish_changing_binding_goes_pending`
- `test_edit_grantee_cannot_widen_sharing_or_grant_data_edit`

## Owner checklist

- Confirm Bridget is already an active member of this organization.
- Open the published page and its **Share** dialog.
- Add Bridget as a person.
- Choose **Can edit** (`edit`).
- Save the grant and check that it shows `edit`, not `edit_data`.
