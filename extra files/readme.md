Gebruik deze file voor het voorbereiden van de CSV file, zodat de datums op de juiste wijze staan. Hierdoor gaat de import van de CSV file succesvol.

Gebruik:
    python fix_dates.py 261010_meterdata.Benthuizen.decoded.csv
    python fix_dates.py 261010_meterdata.Benthuizen.decoded.csv --exclude GV02

excludeer GV02 doordat hij nog kapotte data bevat