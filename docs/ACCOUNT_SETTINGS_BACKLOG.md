# Account/profile follow-up

Owner requested this as a follow-up, not a blocker for current tax and receipt work (28 December 2026).

Read-only membership lookup confirmed the owner role on both existing EU and FZCO companies. CompanySwitcher currently renders Add legal entity as an informational placeholder; it does not call a creation API and therefore does not demonstrate a permission failure. Settings is primarily company settings rather than a discoverable personal account/profile screen.

Implement a visible My account entry with personal details, language, authentication/account controls and company memberships. Keep account ownership, company roles and Samly platform administration distinct. Add an actual owner-authorized company setup flow with the correct country/tax/chart configuration and applicable plan limits. Do not automatically grant platform-admin rights or bypass workspace permissions to provide it.
