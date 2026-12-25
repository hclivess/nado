# IP spoofing, Sybil identities, and fair distribution of the open lane

**This is about fair distribution, not chain safety.** One operator wearing many identities cannot halt the chain,
double-spend or take the bonded lane. What they can do is collect several shares of the free, zero-capital OPEN lane
that was meant to spread to distinct people. Three things bound that:

1. **The lane cap.** The OPEN lane is `OPEN_BPS` = 3000 (30 %) of block slots however many identities register. The split
   permutes slot indices, not identity weight, so more identities share the same 30 %; they never enlarge it
   ([reward-capture-theorem.md](reward-capture-theorem.md), `tests/test_open_cap_adversarial.py`).
2. **One identity per device.** Every `register`, first or renewal, carries a statement from a device's own secure
   hardware, and the chain binds that device to one identity ([device-attestation.md](device-attestation.md),
   `transaction_ops._validate_register`). An identity costs a real device.
3. **The lease.** Presence is a renewable lease of `POSW_LEASE_EPOCHS` = 360 epochs (some device classes hold longer
   ones). An identity that stops proving its device drops out of the registry (`account_ops.get_open_registry`).

What this does not do: it does not make farming impossible. A room full of real phones gets a room full of shares.
The cost is linear in devices, and the lane cap is what holds regardless.

## Why an IP address is never a consensus input

- **Nodes see different IPs for the same identity.** Behind NAT, CGNAT or a VPN the source address differs per observer,
  so two honest nodes would compute different results and fork.
- **Addresses are cheap to a farm and scarce to a person.** A VPN rotates through hundreds, a residential proxy sells
  millions, and one home line holds a whole IPv6 /64. Meanwhile a mobile carrier puts thousands of independent phones
  behind one IPv4 address.

Selection weight, fork choice, finality and validity therefore never read an IP. A relay may rate-limit requests at its
own front door (`ops/ratelimit.py`), which protects the relay and says nothing about identities.

## The rule for any Sybil cost: farm-neutral

A permissionless anchor must cost an automated farm the same as a person, or the farm pays less per identity than the
people it displaces. With no trusted authority some cost per identity is unavoidable (Douceur, 2002). Capital qualifies
(the bonded lane) and so does a physical device with a hardware key; an IP does not
([takeover-resistance.md](takeover-resistance.md), [node-service-reward.md](node-service-reward.md)).

## What was tried and retired

| Mechanism | Why it went |
|---|---|
| 16-bit registration hashcash | A GPU mints thousands of identities in parallel |
| Sequential proof of work per lease, with a difficulty that followed the registration rate | Cannot be parallelized within one identity, but a server simply runs many lanes. About 1,000 of 1,191 identities belonged to two or three operators when it was measured on 2026-09-06 |
| Per-IP registration budget and identity cap | Evadable friction; refused people behind shared addresses |
| Probation (no dividend before the first renewal) | Every rule that applies per identity is linear: a farm pays it a thousand times, as a thousand people would |

All four ended with generation 25 (`tests/test_gen25_retirements.py`), when device attestation replaced them. Two ideas
were considered and not built: proof-of-personhood ceremonies and a refundable bond to enter the open lane. Both end the
"open a link and you are collecting" entry the lane exists for.
