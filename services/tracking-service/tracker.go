package main

import (
	"math"
	"time"
)

type StopRef struct {
	Code             string     `json:"code"`
	Name             string     `json:"name"`
	ScheduledArrival *time.Time `json:"scheduledArrival,omitempty"`
	ETA              *time.Time `json:"eta,omitempty"`
}

// TrainState is what clients see for one running train.
type TrainState struct {
	TripID       string   `json:"tripId"`
	TrainCode    string   `json:"trainCode"`
	TrainName    string   `json:"trainName"`
	RouteCode    string   `json:"routeCode"`
	RouteName    string   `json:"routeName"`
	Lat          float64  `json:"lat"`
	Lng          float64  `json:"lng"`
	SpeedKmh     float64  `json:"speedKmh"`
	Heading      float64  `json:"heading"`
	Status       string   `json:"status"` // NOT_DEPARTED, AT_STATION, RUNNING, ARRIVED
	Progress     float64  `json:"progress"`
	PreviousStop *StopRef `json:"previousStop,omitempty"`
	NextStop     *StopRef `json:"nextStop,omitempty"`
	Origin       StopRef  `json:"origin"`
	Destination  StopRef  `json:"destination"`
	DelayMinutes int      `json:"delayMinutes"`
	// DepartedStops lists the station codes the train has already left, in route order.
	// ticket-service uses it to close boarding checks at a station once the train has gone.
	DepartedStops []string  `json:"departedStops"`
	RecordedAt    time.Time `json:"recordedAt"`
}

// distanceKm uses an equirectangular approximation, plenty accurate over a few hundred km.
func distanceKm(lat1, lng1, lat2, lng2 float64) float64 {
	const r = 6371.0
	x := (lng2 - lng1) * math.Pi / 180 * math.Cos((lat1+lat2)/2*math.Pi/180)
	y := (lat2 - lat1) * math.Pi / 180
	return math.Sqrt(x*x+y*y) * r
}

func bearing(lat1, lng1, lat2, lng2 float64) float64 {
	φ1, φ2 := lat1*math.Pi/180, lat2*math.Pi/180
	Δλ := (lng2 - lng1) * math.Pi / 180
	y := math.Sin(Δλ) * math.Cos(φ2)
	x := math.Cos(φ1)*math.Sin(φ2) - math.Sin(φ1)*math.Cos(φ2)*math.Cos(Δλ)
	return math.Mod(math.Atan2(y, x)*180/math.Pi+360, 360)
}

// project returns how far along segment a->b the point p lies (0..1) and its distance from the segment.
func project(p, a, b Station) (float64, float64) {
	ax, ay := 0.0, 0.0
	cos := math.Cos(a.Lat * math.Pi / 180)
	bx, by := (b.Lng-a.Lng)*cos, b.Lat-a.Lat
	px, py := (p.Lng-a.Lng)*cos, p.Lat-a.Lat
	l2 := bx*bx + by*by
	t := 0.0
	if l2 > 0 {
		t = math.Max(0, math.Min(1, (px*bx+py*by)/l2))
	}
	cx, cy := ax+t*bx, ay+t*by
	return t, math.Sqrt((px-cx)*(px-cx)+(py-cy)*(py-cy)) * 111.32
}

// computeState works out where a train is on its route and how late it is versus the timetable.
func computeState(trip *Trip, lat, lng, speed float64, at time.Time) TrainState {
	stops := trip.Stops
	first, last := stops[0], stops[len(stops)-1]
	s := TrainState{
		TripID: trip.ID, TrainCode: trip.Train.Code, TrainName: trip.Train.Name,
		RouteCode: trip.Route.Code, RouteName: trip.Route.Name,
		Lat: lat, Lng: lng, SpeedKmh: math.Round(speed*10) / 10, RecordedAt: at,
		Origin:      StopRef{Code: first.Station.Code, Name: first.Station.Name},
		Destination: StopRef{Code: last.Station.Code, Name: last.Station.Name, ScheduledArrival: &last.ScheduledArrival},
	}
	p := Station{Lat: lat, Lng: lng}

	// Find the closest segment of the route to the reported position.
	bestSeg, bestT, bestDist := 0, 0.0, math.MaxFloat64
	for i := 0; i < len(stops)-1; i++ {
		t, d := project(p, stops[i].Station, stops[i+1].Station)
		if d < bestDist {
			bestSeg, bestT, bestDist = i, t, d
		}
	}
	from, to := stops[bestSeg], stops[bestSeg+1]
	s.Heading = math.Round(bearing(from.Station.Lat, from.Station.Lng, to.Station.Lat, to.Station.Lng))
	totalKm := last.KmFromOrigin
	kmDone := from.KmFromOrigin + bestT*(to.KmFromOrigin-from.KmFromOrigin)
	if totalKm > 0 {
		s.Progress = math.Round(kmDone/totalKm*1000) / 1000
	}

	// Scheduled time for this point on the line, then delay = actual - scheduled.
	var expected time.Time
	atStation := speed < 3 && (bestT < 0.02 || bestT > 0.98)
	switch {
	case atStation && bestT < 0.02 && bestSeg == 0 && at.Before(first.ScheduledDeparture):
		s.Status = "NOT_DEPARTED"
		expected = at
	case atStation && bestT > 0.98 && bestSeg == len(stops)-2:
		s.Status = "ARRIVED"
		expected = last.ScheduledArrival
	case atStation:
		s.Status = "AT_STATION"
		station := from
		if bestT > 0.98 {
			station = to
		}
		expected = station.ScheduledDeparture
	default:
		s.Status = "RUNNING"
		leg := to.ScheduledArrival.Sub(from.ScheduledDeparture)
		expected = from.ScheduledDeparture.Add(time.Duration(bestT * float64(leg)))
	}
	if delay := at.Sub(expected).Minutes(); delay > 0 {
		s.DelayMinutes = int(math.Round(delay))
	}
	if s.Status == "ARRIVED" {
		s.Progress = 1
	}

	// Stops before the current segment are behind the train. The segment's own start
	// counts too, unless the train is still standing at it.
	departed := bestSeg + 1
	switch {
	case s.Status == "NOT_DEPARTED":
		departed = 0
	case s.Status == "ARRIVED":
		departed = len(stops)
	case s.Status == "AT_STATION" && bestT < 0.02:
		departed = bestSeg
	}
	s.DepartedStops = make([]string, 0, departed)
	for _, st := range stops[:departed] {
		s.DepartedStops = append(s.DepartedStops, st.Station.Code)
	}

	delay := time.Duration(s.DelayMinutes) * time.Minute
	s.PreviousStop = &StopRef{Code: from.Station.Code, Name: from.Station.Name}
	if s.Status != "ARRIVED" {
		next := to
		if s.Status == "NOT_DEPARTED" || (s.Status == "AT_STATION" && bestT < 0.02) {
			s.PreviousStop = nil
			if bestSeg > 0 {
				s.PreviousStop = &StopRef{Code: stops[bestSeg-1].Station.Code, Name: stops[bestSeg-1].Station.Name}
			}
			next = from
			if s.Status == "AT_STATION" {
				next = to
			}
		}
		eta := next.ScheduledArrival.Add(delay)
		s.NextStop = &StopRef{Code: next.Station.Code, Name: next.Station.Name, ScheduledArrival: &next.ScheduledArrival, ETA: &eta}
	}
	destETA := last.ScheduledArrival.Add(delay)
	s.Destination.ETA = &destETA
	return s
}
