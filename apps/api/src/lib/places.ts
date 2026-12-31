/**
 * A photo's place from its GPS, offline (since 0.74.0): the nearest town in a small bundled list, when one is within
 * reach. No geocoding service is asked, so a photo's position never leaves Yard. The list is a few hundred cities and
 * towns; a photo far from all of them gets no place, which is better than a wrong one.
 */

/** [name, country, lat, lon]. */
type Place = readonly [string, string, number, number];

// biome-ignore format: a table reads better one row per line
const PLACES: readonly Place[] = [
	// Nordics
	["Oslo", "Norway", 59.91, 10.75], ["Bergen", "Norway", 60.39, 5.32], ["Trondheim", "Norway", 63.43, 10.39], ["Stavanger", "Norway", 58.97, 5.73],
	["Tromsø", "Norway", 69.65, 18.96], ["Kristiansand", "Norway", 58.15, 8.0], ["Ålesund", "Norway", 62.47, 6.15], ["Bodø", "Norway", 67.28, 14.4],
	["Lillehammer", "Norway", 61.11, 10.47], ["Fredrikstad", "Norway", 59.22, 10.93], ["Drammen", "Norway", 59.74, 10.2], ["Haugesund", "Norway", 59.41, 5.27],
	["Voss", "Norway", 60.63, 6.42], ["Flåm", "Norway", 60.86, 7.11], ["Geiranger", "Norway", 62.1, 7.21], ["Longyearbyen", "Svalbard", 78.22, 15.65],
	["Stockholm", "Sweden", 59.33, 18.07], ["Gothenburg", "Sweden", 57.71, 11.97], ["Malmö", "Sweden", 55.6, 13.0], ["Uppsala", "Sweden", 59.86, 17.64],
	["Umeå", "Sweden", 63.83, 20.26], ["Kiruna", "Sweden", 67.86, 20.23], ["Copenhagen", "Denmark", 55.68, 12.57], ["Aarhus", "Denmark", 56.16, 10.2],
	["Odense", "Denmark", 55.4, 10.39], ["Aalborg", "Denmark", 57.05, 9.92], ["Helsinki", "Finland", 60.17, 24.94], ["Tampere", "Finland", 61.5, 23.76],
	["Turku", "Finland", 60.45, 22.27], ["Oulu", "Finland", 65.01, 25.47], ["Rovaniemi", "Finland", 66.5, 25.73], ["Reykjavík", "Iceland", 64.15, -21.94],
	["Akureyri", "Iceland", 65.68, -18.09], ["Tórshavn", "Faroe Islands", 62.01, -6.77], ["Nuuk", "Greenland", 64.18, -51.72],
	// British Isles
	["London", "UK", 51.51, -0.13], ["Manchester", "UK", 53.48, -2.24], ["Birmingham", "UK", 52.49, -1.89], ["Liverpool", "UK", 53.41, -2.98],
	["Leeds", "UK", 53.8, -1.55], ["Bristol", "UK", 51.45, -2.59], ["Newcastle", "UK", 54.98, -1.61], ["Cambridge", "UK", 52.21, 0.12],
	["Oxford", "UK", 51.75, -1.26], ["Brighton", "UK", 50.82, -0.14], ["Edinburgh", "UK", 55.95, -3.19], ["Glasgow", "UK", 55.86, -4.25],
	["Aberdeen", "UK", 57.15, -2.09], ["Inverness", "UK", 57.48, -4.22], ["Cardiff", "UK", 51.48, -3.18], ["Belfast", "UK", 54.6, -5.93],
	["Dublin", "Ireland", 53.35, -6.26], ["Cork", "Ireland", 51.9, -8.47], ["Galway", "Ireland", 53.27, -9.05],
	// Western Europe
	["Paris", "France", 48.86, 2.35], ["Lyon", "France", 45.76, 4.84], ["Marseille", "France", 43.3, 5.37], ["Nice", "France", 43.7, 7.27],
	["Bordeaux", "France", 44.84, -0.58], ["Toulouse", "France", 43.6, 1.44], ["Nantes", "France", 47.22, -1.55], ["Strasbourg", "France", 48.57, 7.75],
	["Lille", "France", 50.63, 3.06], ["Montpellier", "France", 43.61, 3.88], ["Rennes", "France", 48.11, -1.68], ["Chamonix", "France", 45.92, 6.87],
	["Brussels", "Belgium", 50.85, 4.35], ["Antwerp", "Belgium", 51.22, 4.4], ["Ghent", "Belgium", 51.05, 3.72], ["Luxembourg", "Luxembourg", 49.61, 6.13],
	["Amsterdam", "Netherlands", 52.37, 4.9], ["Rotterdam", "Netherlands", 51.92, 4.48], ["The Hague", "Netherlands", 52.08, 4.3], ["Utrecht", "Netherlands", 52.09, 5.12],
	["Eindhoven", "Netherlands", 51.44, 5.48], ["Groningen", "Netherlands", 53.22, 6.57],
	["Berlin", "Germany", 52.52, 13.4], ["Hamburg", "Germany", 53.55, 9.99], ["Munich", "Germany", 48.14, 11.58], ["Cologne", "Germany", 50.94, 6.96],
	["Frankfurt", "Germany", 50.11, 8.68], ["Stuttgart", "Germany", 48.78, 9.18], ["Düsseldorf", "Germany", 51.23, 6.78], ["Leipzig", "Germany", 51.34, 12.37],
	["Dresden", "Germany", 51.05, 13.74], ["Hanover", "Germany", 52.38, 9.73], ["Nuremberg", "Germany", 49.45, 11.08], ["Bremen", "Germany", 53.08, 8.8],
	["Freiburg", "Germany", 47.99, 7.84], ["Kiel", "Germany", 54.32, 10.14],
	["Zurich", "Switzerland", 47.38, 8.54], ["Geneva", "Switzerland", 46.2, 6.14], ["Basel", "Switzerland", 47.56, 7.59], ["Bern", "Switzerland", 46.95, 7.45],
	["Lausanne", "Switzerland", 46.52, 6.63], ["Lucerne", "Switzerland", 47.05, 8.31], ["Zermatt", "Switzerland", 46.02, 7.75],
	["Vienna", "Austria", 48.21, 16.37], ["Salzburg", "Austria", 47.81, 13.06], ["Innsbruck", "Austria", 47.27, 11.4], ["Graz", "Austria", 47.07, 15.44],
	// Southern Europe
	["Madrid", "Spain", 40.42, -3.7], ["Barcelona", "Spain", 41.39, 2.17], ["Valencia", "Spain", 39.47, -0.38], ["Seville", "Spain", 37.39, -5.98],
	["Málaga", "Spain", 36.72, -4.42], ["Bilbao", "Spain", 43.26, -2.93], ["Granada", "Spain", 37.18, -3.6], ["Palma", "Spain", 39.57, 2.65],
	["Las Palmas", "Spain", 28.12, -15.44], ["Santa Cruz de Tenerife", "Spain", 28.46, -16.25], ["San Sebastián", "Spain", 43.32, -1.98],
	["Lisbon", "Portugal", 38.72, -9.14], ["Porto", "Portugal", 41.15, -8.61], ["Faro", "Portugal", 37.02, -7.93], ["Funchal", "Portugal", 32.65, -16.91],
	["Rome", "Italy", 41.9, 12.5], ["Milan", "Italy", 45.46, 9.19], ["Naples", "Italy", 40.85, 14.27], ["Turin", "Italy", 45.07, 7.69],
	["Florence", "Italy", 43.77, 11.26], ["Venice", "Italy", 45.44, 12.32], ["Bologna", "Italy", 44.49, 11.34], ["Genoa", "Italy", 44.41, 8.93],
	["Palermo", "Italy", 38.12, 13.36], ["Catania", "Italy", 37.5, 15.09], ["Bari", "Italy", 41.12, 16.87], ["Verona", "Italy", 45.44, 10.99],
	["Cagliari", "Italy", 39.22, 9.11], ["Bolzano", "Italy", 46.5, 11.35], ["Valletta", "Malta", 35.9, 14.51],
	["Athens", "Greece", 37.98, 23.73], ["Thessaloniki", "Greece", 40.64, 22.94], ["Heraklion", "Greece", 35.34, 25.13], ["Rhodes", "Greece", 36.43, 28.22],
	["Santorini", "Greece", 36.42, 25.43], ["Nicosia", "Cyprus", 35.17, 33.36],
	// Central and Eastern Europe
	["Prague", "Czechia", 50.08, 14.44], ["Brno", "Czechia", 49.2, 16.61], ["Bratislava", "Slovakia", 48.15, 17.11], ["Budapest", "Hungary", 47.5, 19.04],
	["Warsaw", "Poland", 52.23, 21.01], ["Kraków", "Poland", 50.06, 19.94], ["Gdańsk", "Poland", 54.35, 18.65], ["Wrocław", "Poland", 51.11, 17.04],
	["Poznań", "Poland", 52.41, 16.93], ["Ljubljana", "Slovenia", 46.06, 14.51], ["Zagreb", "Croatia", 45.81, 15.98], ["Split", "Croatia", 43.51, 16.44],
	["Dubrovnik", "Croatia", 42.65, 18.09], ["Belgrade", "Serbia", 44.79, 20.45], ["Sarajevo", "Bosnia and Herzegovina", 43.86, 18.41], ["Podgorica", "Montenegro", 42.44, 19.26],
	["Tirana", "Albania", 41.33, 19.82], ["Skopje", "North Macedonia", 42.0, 21.43], ["Sofia", "Bulgaria", 42.7, 23.32], ["Bucharest", "Romania", 44.43, 26.1],
	["Cluj-Napoca", "Romania", 46.77, 23.6], ["Chișinău", "Moldova", 47.01, 28.86], ["Kyiv", "Ukraine", 50.45, 30.52], ["Lviv", "Ukraine", 49.84, 24.03],
	["Odesa", "Ukraine", 46.48, 30.73], ["Minsk", "Belarus", 53.9, 27.56], ["Vilnius", "Lithuania", 54.69, 25.28], ["Riga", "Latvia", 56.95, 24.11],
	["Tallinn", "Estonia", 59.44, 24.75], ["Tartu", "Estonia", 58.38, 26.72], ["Moscow", "Russia", 55.76, 37.62], ["Saint Petersburg", "Russia", 59.94, 30.31],
	["Istanbul", "Türkiye", 41.01, 28.98], ["Ankara", "Türkiye", 39.93, 32.86], ["Izmir", "Türkiye", 38.42, 27.14], ["Antalya", "Türkiye", 36.9, 30.7],
	["Tbilisi", "Georgia", 41.72, 44.79], ["Yerevan", "Armenia", 40.18, 44.51], ["Baku", "Azerbaijan", 40.41, 49.87],
	// North America
	["New York", "USA", 40.71, -74.01], ["Boston", "USA", 42.36, -71.06], ["Philadelphia", "USA", 39.95, -75.17], ["Washington", "USA", 38.91, -77.04],
	["Baltimore", "USA", 39.29, -76.61], ["Pittsburgh", "USA", 40.44, -80.0], ["Atlanta", "USA", 33.75, -84.39], ["Miami", "USA", 25.76, -80.19],
	["Orlando", "USA", 28.54, -81.38], ["Tampa", "USA", 27.95, -82.46], ["Charlotte", "USA", 35.23, -80.84], ["Raleigh", "USA", 35.78, -78.64],
	["Nashville", "USA", 36.16, -86.78], ["New Orleans", "USA", 29.95, -90.07], ["Chicago", "USA", 41.88, -87.63], ["Detroit", "USA", 42.33, -83.05],
	["Minneapolis", "USA", 44.98, -93.27], ["St. Louis", "USA", 38.63, -90.2], ["Kansas City", "USA", 39.1, -94.58], ["Columbus", "USA", 39.96, -83.0],
	["Cleveland", "USA", 41.5, -81.69], ["Indianapolis", "USA", 39.77, -86.16], ["Milwaukee", "USA", 43.04, -87.91], ["Dallas", "USA", 32.78, -96.8],
	["Houston", "USA", 29.76, -95.37], ["Austin", "USA", 30.27, -97.74], ["San Antonio", "USA", 29.42, -98.49], ["Denver", "USA", 39.74, -104.99],
	["Salt Lake City", "USA", 40.76, -111.89], ["Phoenix", "USA", 33.45, -112.07], ["Las Vegas", "USA", 36.17, -115.14], ["Albuquerque", "USA", 35.08, -106.65],
	["Los Angeles", "USA", 34.05, -118.24], ["San Diego", "USA", 32.72, -117.16], ["San Francisco", "USA", 37.77, -122.42], ["San Jose", "USA", 37.34, -121.89],
	["Oakland", "USA", 37.8, -122.27], ["Sacramento", "USA", 38.58, -121.49], ["Portland", "USA", 45.52, -122.68], ["Seattle", "USA", 47.61, -122.33],
	["Anchorage", "USA", 61.22, -149.9], ["Honolulu", "USA", 21.31, -157.86], ["Toronto", "Canada", 43.65, -79.38], ["Montreal", "Canada", 45.5, -73.57],
	["Ottawa", "Canada", 45.42, -75.7], ["Quebec City", "Canada", 46.81, -71.21], ["Vancouver", "Canada", 49.28, -123.12], ["Calgary", "Canada", 51.05, -114.07],
	["Edmonton", "Canada", 53.55, -113.49], ["Winnipeg", "Canada", 49.9, -97.14], ["Halifax", "Canada", 44.65, -63.57], ["Victoria", "Canada", 48.43, -123.37],
	["Mexico City", "Mexico", 19.43, -99.13], ["Guadalajara", "Mexico", 20.66, -103.35], ["Monterrey", "Mexico", 25.69, -100.32], ["Cancún", "Mexico", 21.16, -86.85],
	["Oaxaca", "Mexico", 17.07, -96.73], ["Havana", "Cuba", 23.11, -82.37], ["San Juan", "Puerto Rico", 18.47, -66.11], ["Panama City", "Panama", 8.98, -79.52],
	["San José", "Costa Rica", 9.93, -84.08], ["Guatemala City", "Guatemala", 14.63, -90.51],
	// South America
	["São Paulo", "Brazil", -23.55, -46.63], ["Rio de Janeiro", "Brazil", -22.91, -43.17], ["Brasília", "Brazil", -15.79, -47.88], ["Salvador", "Brazil", -12.97, -38.5],
	["Belo Horizonte", "Brazil", -19.92, -43.94], ["Porto Alegre", "Brazil", -30.03, -51.23], ["Recife", "Brazil", -8.05, -34.88], ["Manaus", "Brazil", -3.12, -60.02],
	["Buenos Aires", "Argentina", -34.6, -58.38], ["Córdoba", "Argentina", -31.42, -64.18], ["Mendoza", "Argentina", -32.89, -68.83], ["Ushuaia", "Argentina", -54.8, -68.3],
	["Santiago", "Chile", -33.45, -70.67], ["Valparaíso", "Chile", -33.05, -71.62], ["Lima", "Peru", -12.05, -77.04], ["Cusco", "Peru", -13.53, -71.97],
	["Bogotá", "Colombia", 4.71, -74.07], ["Medellín", "Colombia", 6.24, -75.58], ["Cartagena", "Colombia", 10.39, -75.48], ["Quito", "Ecuador", -0.18, -78.47],
	["Caracas", "Venezuela", 10.48, -66.9], ["Montevideo", "Uruguay", -34.9, -56.16], ["La Paz", "Bolivia", -16.5, -68.15], ["Asunción", "Paraguay", -25.26, -57.58],
	// Africa and the Middle East
	["Cairo", "Egypt", 30.04, 31.24], ["Alexandria", "Egypt", 31.2, 29.92], ["Marrakesh", "Morocco", 31.63, -8.0], ["Casablanca", "Morocco", 33.57, -7.59],
	["Tunis", "Tunisia", 36.81, 10.18], ["Algiers", "Algeria", 36.75, 3.06], ["Lagos", "Nigeria", 6.52, 3.38], ["Accra", "Ghana", 5.6, -0.19],
	["Dakar", "Senegal", 14.72, -17.47], ["Nairobi", "Kenya", -1.29, 36.82], ["Addis Ababa", "Ethiopia", 9.03, 38.74], ["Kampala", "Uganda", 0.35, 32.58],
	["Dar es Salaam", "Tanzania", -6.79, 39.21], ["Zanzibar", "Tanzania", -6.16, 39.19], ["Kigali", "Rwanda", -1.95, 30.06], ["Johannesburg", "South Africa", -26.2, 28.05],
	["Cape Town", "South Africa", -33.92, 18.42], ["Durban", "South Africa", -29.86, 31.02], ["Windhoek", "Namibia", -22.56, 17.08], ["Antananarivo", "Madagascar", -18.88, 47.51],
	["Port Louis", "Mauritius", -20.16, 57.5], ["Tel Aviv", "Israel", 32.09, 34.78], ["Jerusalem", "Israel", 31.77, 35.21], ["Amman", "Jordan", 31.95, 35.93],
	["Beirut", "Lebanon", 33.89, 35.5], ["Dubai", "UAE", 25.2, 55.27], ["Abu Dhabi", "UAE", 24.45, 54.38], ["Doha", "Qatar", 25.29, 51.53],
	["Riyadh", "Saudi Arabia", 24.71, 46.68], ["Jeddah", "Saudi Arabia", 21.49, 39.19], ["Muscat", "Oman", 23.59, 58.41], ["Tehran", "Iran", 35.69, 51.39],
	// Asia
	["Tokyo", "Japan", 35.68, 139.69], ["Yokohama", "Japan", 35.44, 139.64], ["Osaka", "Japan", 34.69, 135.5], ["Kyoto", "Japan", 35.01, 135.77],
	["Nagoya", "Japan", 35.18, 136.91], ["Sapporo", "Japan", 43.06, 141.35], ["Fukuoka", "Japan", 33.59, 130.4], ["Hiroshima", "Japan", 34.39, 132.46],
	["Naha", "Japan", 26.21, 127.68], ["Seoul", "South Korea", 37.57, 126.98], ["Busan", "South Korea", 35.18, 129.08], ["Jeju", "South Korea", 33.5, 126.53],
	["Beijing", "China", 39.9, 116.41], ["Shanghai", "China", 31.23, 121.47], ["Guangzhou", "China", 23.13, 113.26], ["Shenzhen", "China", 22.54, 114.06],
	["Chengdu", "China", 30.57, 104.07], ["Xi'an", "China", 34.34, 108.94], ["Hangzhou", "China", 30.27, 120.16], ["Wuhan", "China", 30.59, 114.31],
	["Hong Kong", "China", 22.32, 114.17], ["Macau", "China", 22.2, 113.54], ["Taipei", "Taiwan", 25.03, 121.57], ["Kaohsiung", "Taiwan", 22.63, 120.3],
	["Ulaanbaatar", "Mongolia", 47.89, 106.91], ["Bangkok", "Thailand", 13.76, 100.5], ["Chiang Mai", "Thailand", 18.79, 98.98], ["Phuket", "Thailand", 7.88, 98.39],
	["Hanoi", "Vietnam", 21.03, 105.85], ["Ho Chi Minh City", "Vietnam", 10.82, 106.63], ["Da Nang", "Vietnam", 16.05, 108.2], ["Phnom Penh", "Cambodia", 11.56, 104.92],
	["Siem Reap", "Cambodia", 13.36, 103.86], ["Vientiane", "Laos", 17.98, 102.63], ["Yangon", "Myanmar", 16.84, 96.17], ["Kuala Lumpur", "Malaysia", 3.14, 101.69],
	["Penang", "Malaysia", 5.41, 100.33], ["Singapore", "Singapore", 1.35, 103.82], ["Jakarta", "Indonesia", -6.21, 106.85], ["Bali", "Indonesia", -8.65, 115.22],
	["Yogyakarta", "Indonesia", -7.8, 110.36], ["Manila", "Philippines", 14.6, 120.98], ["Cebu", "Philippines", 10.32, 123.89], ["Delhi", "India", 28.61, 77.21],
	["Mumbai", "India", 19.08, 72.88], ["Bengaluru", "India", 12.97, 77.59], ["Chennai", "India", 13.08, 80.27], ["Kolkata", "India", 22.57, 88.36],
	["Hyderabad", "India", 17.39, 78.49], ["Pune", "India", 18.52, 73.86], ["Jaipur", "India", 26.91, 75.79], ["Goa", "India", 15.5, 73.83],
	["Kathmandu", "Nepal", 27.72, 85.32], ["Colombo", "Sri Lanka", 6.93, 79.86], ["Dhaka", "Bangladesh", 23.81, 90.41], ["Karachi", "Pakistan", 24.86, 67.0],
	["Lahore", "Pakistan", 31.55, 74.34], ["Malé", "Maldives", 4.18, 73.51], ["Almaty", "Kazakhstan", 43.24, 76.89], ["Tashkent", "Uzbekistan", 41.3, 69.24],
	// Oceania
	["Sydney", "Australia", -33.87, 151.21], ["Melbourne", "Australia", -37.81, 144.96], ["Brisbane", "Australia", -27.47, 153.03], ["Perth", "Australia", -31.95, 115.86],
	["Adelaide", "Australia", -34.93, 138.6], ["Canberra", "Australia", -35.28, 149.13], ["Hobart", "Australia", -42.88, 147.33], ["Darwin", "Australia", -12.46, 130.84],
	["Cairns", "Australia", -16.92, 145.77], ["Gold Coast", "Australia", -28.02, 153.4], ["Auckland", "New Zealand", -36.85, 174.76], ["Wellington", "New Zealand", -41.29, 174.78],
	["Christchurch", "New Zealand", -43.53, 172.64], ["Queenstown", "New Zealand", -45.03, 168.66], ["Suva", "Fiji", -18.14, 178.44], ["Papeete", "French Polynesia", -17.54, -149.57],
];

/** How far from a town a photo still counts as taken there. */
export const PLACE_RADIUS_KM = 60;

const R = 6371;
const rad = (d: number) => (d * Math.PI) / 180;

/** The great-circle distance between two points, in km. */
export function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
	const dLat = rad(lat2 - lat1);
	const dLon = rad(lon2 - lon1);
	const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
	return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** "Bergen, Norway" for a point near Bergen; null for one far from every town on the list, or no point. */
export function placeOf(lat: number | null | undefined, lon: number | null | undefined): string | null {
	if (lat == null || lon == null || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
	let best: Place | null = null;
	let bestKm = PLACE_RADIUS_KM;
	for (const p of PLACES) {
		// A cheap box first: one degree of latitude is 111 km.
		if (Math.abs(p[2] - lat) > 1) continue;
		const km = distanceKm(lat, lon, p[2], p[3]);
		if (km <= bestKm) {
			best = p;
			bestKm = km;
		}
	}
	return best ? `${best[0]}, ${best[1]}` : null;
}
