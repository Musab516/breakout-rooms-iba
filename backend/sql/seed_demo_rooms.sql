-- OPTIONAL TEST DATA ONLY. These room names, locations and hours are fictitious placeholders.
-- Confirm real room inventory and rules with IBA before deployment.
INSERT INTO public.rooms (id,name,location,capacity,status,bookable_start,bookable_end,facilities)
VALUES
  ('room_demo_1','Demo Room 1','Example Main Campus Building',8,'Active','09:00','20:00',ARRAY['Whiteboard','Display']),
  ('room_demo_2','Demo Room 2','Example Academic Building',4,'Active','09:00','17:00',ARRAY['Whiteboard']),
  ('room_demo_3','Demo Room 3','Example Closed Room',6,'Inactive','09:00','17:00',ARRAY[]::text[])
ON CONFLICT (id) DO NOTHING;
