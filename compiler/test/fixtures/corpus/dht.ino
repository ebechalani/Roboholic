// DHT sensor library: temperature and humidity to the Serial Monitor.
#include <DHT.h>

DHT dht(2, DHT11);

void setup() {
  Serial.begin(9600);
  dht.begin();
}

void loop() {
  float humidity = dht.readHumidity();
  float temperature = dht.readTemperature();
  if (isnan(humidity) || isnan(temperature)) {
    Serial.println("No answer from the sensor");
  } else {
    Serial.print(temperature);
    Serial.print(" C  ");
    Serial.print(humidity);
    Serial.println(" %");
  }
  delay(2000);
}
