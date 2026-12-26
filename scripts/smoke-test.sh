#!/usr/bin/env bash
# End-to-end smoke test through the API gateway: search, hold, book, pay, get tickets, validate, cancel.
# Usage: GATEWAY=http://localhost:8080 ./scripts/smoke-test.sh
set -euo pipefail
GW=${GATEWAY:-http://localhost:8080}/api/v1
need() { command -v "$1" >/dev/null || { echo "Please install $1"; exit 1; }; }
need curl; need jq
j() { curl -sS -H 'content-type: application/json' "$@"; }
step() { printf '\n\033[1m== %s\033[0m\n' "$*"; }

step "Sign in"
P=$(j -XPOST $GW/auth/login -d '{"email":"passenger@railflow.dev","password":"Password123!"}' | jq -r .accessToken)
S=$(j -XPOST $GW/auth/login -d '{"email":"staff@railflow.dev","password":"Password123!"}' | jq -r .accessToken)
A=$(j -XPOST $GW/auth/login -d '{"email":"admin@railflow.dev","password":"Password123!"}' | jq -r .accessToken)
[ "$P" != null ] && echo "passenger, staff and admin signed in"

step "Search Accra -> Kumasi tomorrow"
DATE=$(date -u -d tomorrow +%F 2>/dev/null || date -u -v+1d +%F)
TRIP=$(j "$GW/trips?from=ACC&to=KSI&date=$DATE" | jq -r '.[0].tripId')
echo "trip $TRIP"

step "Pick two free economy seats"
SEATS=$(j $GW/trips/$TRIP/seatmap | jq -c '[.coaches[] | select(.class=="ECONOMY") | .seats[].id]')
TAKEN=$(j $GW/trips/$TRIP/availability | jq -c '.booked + .held')
PICK=$(jq -cn --argjson s "$SEATS" --argjson t "$TAKEN" '[$s[] | select(. as $x | $t | index($x) | not)][0:2]')
echo "seats $PICK"

step "Hold seats"
HOLD=$(j -XPOST $GW/holds -H "authorization: Bearer $P" -d "{\"tripId\":\"$TRIP\",\"seatIds\":$PICK}" | jq -r .holdId)
echo "hold $HOLD"

step "Create booking"
PAX=$(jq -cn --argjson s "$PICK" '[{seatId:$s[0],name:"Esi Mensah"},{seatId:$s[1],name:"Yaw Mensah"}]')
BOOKING=$(j -XPOST $GW/bookings -H "authorization: Bearer $P" -d "{\"holdId\":\"$HOLD\",\"fromStation\":\"ACC\",\"toStation\":\"KSI\",\"passengers\":$PAX}")
BID=$(echo "$BOOKING" | jq -r .id); echo "$BOOKING" | jq -c '{reference,status,totalAmount,currency}'

step "Declined card (ends 0002)"
j -XPOST $GW/payments -H "authorization: Bearer $P" -H "idempotency-key: $(uuidgen 2>/dev/null || cat /proc/sys/kernel/random/uuid)" \
  -d "{\"bookingId\":\"$BID\",\"method\":\"CARD\",\"card\":{\"number\":\"4000 0000 0000 0002\",\"expiry\":\"12/29\",\"cvc\":\"123\",\"name\":\"Esi Mensah\"}}" | jq -c .error

step "Pay with a good card"
j -XPOST $GW/payments -H "authorization: Bearer $P" -H "idempotency-key: $(uuidgen 2>/dev/null || cat /proc/sys/kernel/random/uuid)" \
  -d "{\"bookingId\":\"$BID\",\"method\":\"CARD\",\"card\":{\"number\":\"4242 4242 4242 4242\",\"expiry\":\"12/29\",\"cvc\":\"123\",\"name\":\"Esi Mensah\"}}" | jq -c '{status,amount,payerHint}'

step "Wait for booking confirmation and tickets"
for i in $(seq 1 20); do
  STATUS=$(j $GW/bookings/$BID -H "authorization: Bearer $P" | jq -r .status)
  COUNT=$(j "$GW/tickets?bookingId=$BID" -H "authorization: Bearer $P" | jq length)
  [ "$STATUS" = CONFIRMED ] && [ "$COUNT" -ge 2 ] && break; sleep 0.5
done
echo "booking $STATUS, $COUNT tickets"
QR=$(j "$GW/tickets?bookingId=$BID" -H "authorization: Bearer $P" | jq -r '.[0].qrPayload')
CODE=$(j "$GW/tickets?bookingId=$BID" -H "authorization: Bearer $P" | jq -r '.[1].code')

step "Staff scans tickets"
j -XPOST $GW/tickets/validate -H "authorization: Bearer $S" -d "{\"code\":\"$QR\",\"tripId\":\"$TRIP\"}" | jq -r '"QR scan: " + .result'
j -XPOST $GW/tickets/validate -H "authorization: Bearer $S" -d "{\"code\":\"$QR\",\"tripId\":\"$TRIP\"}" | jq -r '"Same QR again: " + .result'
j -XPOST $GW/tickets/validate -H "authorization: Bearer $S" -d "{\"code\":\"$(echo "$QR" | sed 's/^RF1\.e/RF1.f/')\"}" | jq -r '"Tampered QR: " + .result'
j $GW/trips/$TRIP/manifest -H "authorization: Bearer $S" | jq -c '{total,boarded}'

step "Passenger cancels, refund and void follow"
j -XPOST $GW/bookings/$BID/cancel -H "authorization: Bearer $P" -d '{}' | jq -c '{status,cancelReason}'
sleep 3
j "$GW/payments?bookingId=$BID" -H "authorization: Bearer $P" | jq -c '[.[] | {status,payerHint}]'
j -XPOST $GW/tickets/validate -H "authorization: Bearer $S" -d "{\"code\":\"$CODE\"}" | jq -r '"Cancelled ticket scan: " + .result'

step "Security checks"
echo "no token on bookings: $(curl -s -o /dev/null -w '%{http_code}' $GW/bookings)"
echo "internal endpoint via gateway: $(curl -s -o /dev/null -w '%{http_code}' $GW/internal/trips/active)"
echo "passenger on admin stats: $(curl -s -o /dev/null -w '%{http_code}' -H "authorization: Bearer $P" $GW/bookings/stats)"
echo "admin on stats: $(curl -s -o /dev/null -w '%{http_code}' -H "authorization: Bearer $A" $GW/bookings/stats)"
printf '\n\033[32mSmoke test finished\033[0m\n'
