INSERT INTO work_activities(farmer_id,name)
SELECT f.id,n.name FROM farmers f
CROSS JOIN (SELECT 'खरपतवार निकालना' AS name UNION ALL SELECT 'कटाई' UNION ALL SELECT 'बुवाई' UNION ALL SELECT 'सिंचाई' UNION ALL SELECT 'अन्य काम') n
WHERE NOT EXISTS (SELECT 1 FROM work_activities w WHERE w.farmer_id=f.id AND w.name=n.name);

CREATE TRIGGER farmers_seed_work_activities
AFTER INSERT ON farmers
BEGIN
  INSERT INTO work_activities(farmer_id,name)
  VALUES (NEW.id,'खरपतवार निकालना'),(NEW.id,'कटाई'),(NEW.id,'बुवाई'),(NEW.id,'सिंचाई'),(NEW.id,'अन्य काम');
END;
