#[cfg(test)]
mod tests {
    use super::*;
    use snapx_parser::Sb3Parser;

    #[test]
    fn test_sb3_converter_creation() {
        let converter = Sb3Converter::new();
        assert!(converter.blocks.is_empty());
        assert!(converter.current_sprite.is_none());
    }

    #[test]
    fn test_convert_empty_project() {
        let mut converter = Sb3Converter::new();

        let sb3_project = snapx_parser::Sb3Project {
            targets: vec![],
            monitors: vec![],
            extensions: vec![],
            meta: snapx_parser::Sb3Meta {
                semver: "3.0.0".to_string(),
                vm: "0.2.0".to_string(),
                agent: "Test".to_string(),
            },
        };

        let result = converter.convert(sb3_project);
        assert!(result.is_ok());
    }

    #[test]
    fn test_is_event_hat() {
        let converter = Sb3Converter::new();

        assert!(converter.is_event_hat("event_whenflagclicked"));
        assert!(converter.is_event_hat("event_whenkeypressed"));
        assert!(converter.is_event_hat("event_whenthisspriteclicked"));
        assert!(converter.is_event_hat("control_start_as_clone"));

        assert!(!converter.is_event_hat("motion_movesteps"));
        assert!(!converter.is_event_hat("looks_show"));
    }

    #[test]
    fn test_parse_primitive_value_number() {
        let converter = Sb3Converter::new();

        let value = serde_json::json!([4, "42"]);
        let arr = value.as_array().unwrap();
        let result = converter.parse_primitive_value(arr).unwrap();

        if let Expression::Number(n) = result {
            assert_eq!(n, 42.0);
        } else {
            panic!("Expected Number expression");
        }
    }

    #[test]
    fn test_parse_primitive_value_string() {
        let converter = Sb3Converter::new();

        let value = serde_json::json!([10, "hello"]);
        let arr = value.as_array().unwrap();
        let result = converter.parse_primitive_value(arr).unwrap();

        if let Expression::String(s) = result {
            assert_eq!(s, "hello");
        } else {
            panic!("Expected String expression");
        }
    }
}
