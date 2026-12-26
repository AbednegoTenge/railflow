package main

import (
	"testing"
	"time"
)

func testTrip() *Trip {
	dep := time.Date(2026, 12, 20, 6, 0, 0, 0, time.UTC)
	mk := func(seq int, code string, lat, lng float64, min int, km float64) Stop {
		arr := dep.Add(time.Duration(min) * time.Minute)
		d := arr
		if seq > 1 {
			d = arr.Add(2 * time.Minute)
		}
		return Stop{Seq: seq, Station: Station{Code: code, Name: code, Lat: lat, Lng: lng}, MinutesFromOrigin: min, KmFromOrigin: km, ScheduledArrival: arr, ScheduledDeparture: d}
	}
	t := &Trip{ID: "t1", DepartureAt: dep}
	t.Stops = []Stop{mk(1, "ACC", 5.55, -0.21, 0, 0), mk(2, "BAT", 5.63, -0.13, 18, 15), mk(3, "TMA", 5.67, -0.02, 35, 30)}
	return t
}

func TestOnTimeMidway(t *testing.T) {
	trip := testTrip()
	// Halfway between ACC and BAT, exactly 9 minutes after departure.
	s := computeState(trip, 5.59, -0.17, 50, trip.DepartureAt.Add(9*time.Minute))
	if s.Status != "RUNNING" || s.DelayMinutes != 0 || s.NextStop.Code != "BAT" {
		t.Fatalf("unexpected state %+v", s)
	}
}

func TestLateTrain(t *testing.T) {
	trip := testTrip()
	s := computeState(trip, 5.59, -0.17, 50, trip.DepartureAt.Add(29*time.Minute))
	if s.DelayMinutes != 20 {
		t.Fatalf("want 20 minutes late, got %d", s.DelayMinutes)
	}
	if s.Destination.ETA.Sub(*s.Destination.ScheduledArrival) != 20*time.Minute {
		t.Fatalf("destination ETA not shifted by delay")
	}
}

func TestArrived(t *testing.T) {
	trip := testTrip()
	s := computeState(trip, 5.67, -0.02, 0, trip.DepartureAt.Add(36*time.Minute))
	if s.Status != "ARRIVED" || s.Progress != 1 || s.DelayMinutes != 1 {
		t.Fatalf("unexpected %+v", s)
	}
}

func TestDepartedStops(t *testing.T) {
	trip := testTrip()
	before := computeState(trip, 5.5502, -0.2174, 0, trip.DepartureAt.Add(-5*time.Minute))
	if len(before.DepartedStops) != 0 {
		t.Fatalf("nothing should have departed yet, got %v", before.DepartedStops)
	}
	mid := computeState(trip, 5.59, -0.17, 50, trip.DepartureAt.Add(9*time.Minute))
	if len(mid.DepartedStops) != 1 || mid.DepartedStops[0] != "ACC" {
		t.Fatalf("want [ACC] departed, got %v", mid.DepartedStops)
	}
	end := computeState(trip, 5.67, -0.02, 0, trip.DepartureAt.Add(36*time.Minute))
	if len(end.DepartedStops) != len(trip.Stops) {
		t.Fatalf("all stops should be behind an arrived train, got %v", end.DepartedStops)
	}
}
