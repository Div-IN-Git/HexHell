"""Turn-position balance report for sim-results.csv (standard library only).  python3 tools/sim/analyse.py"""
import csv
import math
import statistics

with open("sim-results.csv", newline="") as f:
    rows = [r for r in csv.DictReader(f) if r["finished"] == "true"]

players = int(rows[0]["players"])
n = len(rows)
fair = 1 / players
margin = 1.96 * math.sqrt(fair * (1 - fair) / n)

print(f"{n} finished games, median {statistics.median(int(r['turns']) for r in rows):.0f} turns")
for seat in range(players):
    rate = sum(int(r["winner_seat"]) == seat for r in rows) / n
    flag = "" if abs(rate - fair) <= margin else "  <-- outside the 95% range for a fair position"
    print(f"turn position {seat + 1}: {rate:6.1%}{flag}")
