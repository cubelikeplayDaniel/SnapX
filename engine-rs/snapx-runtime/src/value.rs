use serde::{Deserialize, Serialize};
use std::fmt;

/// SnapX 的值类型系统
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub enum Value {
    /// 数字（所有数值都用 f64）
    Number(f64),
    /// 字符串
    String(String),
    /// 布尔值
    Boolean(bool),
    /// 列表（支持嵌套）
    List(Vec<Value>),
    /// 角色引用
    Sprite(String),
    /// 造型引用
    Costume(String),
    /// 声音引用
    Sound(String),
    /// 函数（第一类对象）
    Function(FunctionValue),
    /// 空值
    Null,
}

/// 函数值（支持闭包）
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FunctionValue {
    pub params: Vec<String>,
    pub body: Vec<u8>, // 序列化的字节码
    pub closure: Vec<(String, Value)>, // 捕获的变量
}

impl Value {
    /// 转换为数字
    pub fn as_number(&self) -> f64 {
        match self {
            Value::Number(n) => *n,
            Value::String(s) => s.parse().unwrap_or(0.0),
            Value::Boolean(b) => if *b { 1.0 } else { 0.0 },
            _ => 0.0,
        }
    }

    /// 转换为字符串
    pub fn as_string(&self) -> String {
        match self {
            Value::String(s) => s.clone(),
            Value::Number(n) => {
                // Scratch 风格的数字转字符串
                if n.fract() == 0.0 && n.abs() < 1e10 {
                    format!("{}", *n as i64)
                } else {
                    format!("{}", n)
                }
            }
            Value::Boolean(b) => if *b { "真".to_string() } else { "假".to_string() },
            Value::List(items) => {
                let strs: Vec<String> = items.iter().map(|v| v.as_string()).collect();
                format!("[{}]", strs.join(", "))
            }
            Value::Null => "".to_string(),
            _ => format!("{:?}", self),
        }
    }

    /// 转换为布尔值
    pub fn as_boolean(&self) -> bool {
        match self {
            Value::Boolean(b) => *b,
            Value::Number(n) => *n != 0.0,
            Value::String(s) => !s.is_empty() && s != "假" && s != "false",
            Value::List(items) => !items.is_empty(),
            Value::Null => false,
            _ => true,
        }
    }

    /// 类型检查
    pub fn type_name(&self) -> &str {
        match self {
            Value::Number(_) => "数字",
            Value::String(_) => "文本",
            Value::Boolean(_) => "布尔",
            Value::List(_) => "列表",
            Value::Sprite(_) => "角色",
            Value::Costume(_) => "造型",
            Value::Sound(_) => "声音",
            Value::Function(_) => "函数",
            Value::Null => "空",
        }
    }

    /// 比较相等（Scratch 风格）
    pub fn equals(&self, other: &Value) -> bool {
        match (self, other) {
            (Value::Number(a), Value::Number(b)) => (a - b).abs() < 1e-10,
            (Value::String(a), Value::String(b)) => a == b,
            (Value::Boolean(a), Value::Boolean(b)) => a == b,
            // Scratch 允许数字和字符串比较
            (Value::Number(n), Value::String(s)) | (Value::String(s), Value::Number(n)) => {
                s.parse::<f64>().map(|sn| (n - sn).abs() < 1e-10).unwrap_or(false)
            }
            _ => false,
        }
    }

    /// 比较大小
    pub fn less_than(&self, other: &Value) -> bool {
        let a = self.as_number();
        let b = other.as_number();
        a < b
    }
}

impl fmt::Display for Value {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}", self.as_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_number_conversion() {
        let v = Value::Number(42.0);
        assert_eq!(v.as_number(), 42.0);
        assert_eq!(v.as_string(), "42");
        assert_eq!(v.as_boolean(), true);
    }

    #[test]
    fn test_string_conversion() {
        let v = Value::String("123".to_string());
        assert_eq!(v.as_number(), 123.0);
        assert_eq!(v.as_string(), "123");

        let v2 = Value::String("abc".to_string());
        assert_eq!(v2.as_number(), 0.0);
    }

    #[test]
    fn test_scratch_equality() {
        let num = Value::Number(42.0);
        let str = Value::String("42".to_string());
        assert!(num.equals(&str));
    }

    #[test]
    fn test_list() {
        let list = Value::List(vec![
            Value::Number(1.0),
            Value::String("hello".to_string()),
            Value::Boolean(true),
        ]);
        assert_eq!(list.as_string(), "[1, hello, 真]");
    }
}
