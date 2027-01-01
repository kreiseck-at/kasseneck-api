/**
 * Fahrtplattformen am Beleg (`platform`, Server 2027-01): woher die Fahrt kam. Wie bezahlt wurde, steht daneben in
 * `payments` (bar oder Karte). Ohne das Feld ist es eine direkte Fahrt.
 *
 * Die Liste ist der Stand dieses Pakets, fuer Auswahl und Beschriftung. Was gilt, entscheidet der Server
 * (`invalid_platform`); gelesen wird darum jeder Text, auch eine Plattform, die hier noch fehlt.
 */
export const RIDE_PLATFORMS = Object.freeze(['uber', 'bolt', 'freenow'] as const);

export type RidePlatform = (typeof RIDE_PLATFORMS)[number];
