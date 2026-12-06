CREATE FUNCTION public.replace_timetable_plan(p_plan_id uuid, p_courses jsonb)
RETURNS TABLE (id uuid, day_of_week integer, period integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  PERFORM 1 FROM public.timetable_plans p
  WHERE p.id = p_plan_id AND p.user_id = (SELECT auth.uid()) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'TIMETABLE_PLAN_NOT_FOUND' USING ERRCODE = '42501'; END IF;

  IF jsonb_typeof(p_courses) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'TIMETABLE_INVALID_COURSES'; END IF;
  IF jsonb_array_length(p_courses) > 36 OR EXISTS (
    SELECT 1 FROM jsonb_populate_recordset(NULL::public.timetable_items, p_courses) AS c
    WHERE c.day_of_week IS NULL OR c.day_of_week NOT BETWEEN 0 AND 5
       OR c.period IS NULL OR c.period NOT BETWEEN 1 AND 6
       OR NULLIF(btrim(c.custom_title), '') IS NULL
  ) THEN RAISE EXCEPTION 'TIMETABLE_INVALID_COURSES'; END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_populate_recordset(NULL::public.timetable_items, p_courses) AS c
    GROUP BY c.day_of_week, c.period HAVING count(*) > 1
  ) THEN RAISE EXCEPTION 'TIMETABLE_DUPLICATE_SLOT'; END IF;

  DELETE FROM public.timetable_items t WHERE t.plan_id = p_plan_id;
  RETURN QUERY
  INSERT INTO public.timetable_items AS t
    (plan_id, day_of_week, period, custom_title, custom_room, custom_prof,
     credits, color_idx, target_grade, actual_grade, absences)
  SELECT p_plan_id, c.day_of_week, c.period, c.custom_title, c.custom_room, c.custom_prof,
    c.credits, c.color_idx, c.target_grade, c.actual_grade, c.absences
  FROM jsonb_populate_recordset(NULL::public.timetable_items, p_courses) AS c
  RETURNING t.id, t.day_of_week::integer, t.period::integer;
END;
$$;

REVOKE ALL ON FUNCTION public.replace_timetable_plan(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.replace_timetable_plan(uuid, jsonb) TO authenticated;
